import type { WebSocket, RawData } from "ws";
import { RoomError, RoomFullError } from "./room-store.js";
import type { RoomHttpOptions } from "./http.js";
import type { RoomGateway } from "./gateway.js";
import {
  AUTH_DEADLINE_MS,
  REFUSED_CLOSE_GRACE_MS,
  readAuthFrame,
  type AuthFrame,
} from "./socket-auth.js";
import {
  CLOSE_ROOM_ENDED,
  CLOSE_ROOM_FULL,
  CLOSE_UNAUTHENTICATED,
} from "fuse-network-protocol";

/** What `ws` reports for a socket that ended without a close frame. */
const CLOSE_ABNORMAL = 1006;

export type RoomSchedule = NonNullable<RoomHttpOptions["schedule"]>;

interface PendingAdmission {
  ws: WebSocket;
  code: string;
  address: string;
  gateway: RoomGateway;
  schedule: RoomSchedule;
  resolve: () => void;
  reject: (error: unknown) => void;
}
/** Own the authentication deadline, buffered frames and room membership for one upgraded socket. */
export class RoomSocket {
  private connectionId?: string;
  private closed = false;
  private pending: string[] = [];
  // "auth": only an `auth` frame is read. "rejected": nothing is read again.
  private phase: "auth" | "admitted" | "rejected" = "auth";
  private cancelDeadline?: () => void;
  private readonly untilClosed: Promise<void>;
  // Set once the socket has closed: whether the seat is kept for the page to resume. A socket that
  // just stops (1006: the platform's hourly cut, a network change, a stopped instance) said no goodbye,
  // so its page is taken to be coming back; a close frame from the page is the page leaving.
  private hold = false;
  constructor(private readonly admission: PendingAdmission) {
    const { ws } = admission;
    this.untilClosed = new Promise<void>((resolve) =>
      ws.once("close", resolve),
    );
  }
  listen() {
    const { ws, schedule } = this.admission;
    this.cancelDeadline = schedule(() => {
      if (this.phase === "auth")
        this.refuse(new RoomError(401, "Authentication timed out"));
    }, AUTH_DEADLINE_MS);
    ws.on("message", (raw, binary) => this.receive(raw, binary));
    ws.on("close", (code) => this.close(code));
    ws.on("error", () => {
      // `ws` reports a frame it will not parse (a protocol violation, or one past `maxPayload`) here, not a
      // network drop. As a first frame that is a bad authentication attempt like any other.
      if (this.phase === "auth")
        this.refuse(new RoomError(401, "Authentication required"));
      ws.close();
    });
  }
  private refuse(error: RoomError) {
    this.phase = "rejected";
    this.cancelDeadline?.();
    this.admission.reject(error);
  }
  private admit(frame: AuthFrame) {
    const { gateway, code, ws, address, reject } = this.admission;
    this.phase = "admitted";
    this.cancelDeadline?.();
    void gateway
      .connect(
        code,
        frame.token,
        ws,
        frame.gameId,
        frame.resume,
        address,
        this.untilClosed,
      )
      .then((id) => this.welcome(id))
      .catch(reject);
  }
  private welcome(id: string) {
    const { gateway, ws, resolve } = this.admission;
    this.connectionId = id;
    if (this.closed) {
      void gateway.disconnect(id, { socket: ws, hold: this.hold });
      resolve();
      return;
    }
    for (const data of this.pending) void gateway.receive(id, data, ws);
    this.pending = [];
    resolve();
  }
  private receive(raw: RawData, binary: boolean) {
    const { ws, gateway } = this.admission;
    if (this.phase === "rejected") return;
    if (this.phase === "auth") {
      // Whatever arrives first is the authentication attempt; it is never handed to the gateway.
      const frame = readAuthFrame(raw.toString(), binary);
      if (frame === undefined)
        // Nothing about the frame is echoed or logged.
        this.refuse(new RoomError(401, "Authentication required"));
      else this.admit(frame);
      return;
    }
    if (binary) {
      ws.close(1003, "Text frames required");
      return;
    }
    const data = raw.toString();
    if (this.connectionId) void gateway.receive(this.connectionId, data, ws);
    else if (this.pending.length < 4) this.pending.push(data);
    else ws.close(1008, "Wait for welcome");
  }
  private close(closeCode: number) {
    const { ws, gateway, resolve } = this.admission;
    this.closed = true;
    this.hold = closeCode === CLOSE_ABNORMAL;
    this.pending = [];
    // Leaving before authenticating frees the slot and is not a failure. Charging it would stop nobody —
    // a slot can be held to the deadline and then authenticated for free — and it would land on honest
    // pages: one closed, frozen or dropped within a round trip of the upgrade.
    if (this.phase === "auth") {
      this.phase = "rejected";
      this.cancelDeadline?.();
      resolve();
    }
    if (this.connectionId)
      void gateway.disconnect(this.connectionId, {
        socket: ws,
        hold: this.hold,
      });
  }
}

const REFUSAL_CODES: ReadonlyMap<number, number> = new Map([
  [503, 1013],
  [404, CLOSE_ROOM_ENDED],
  [401, CLOSE_UNAUTHENTICATED],
]);

/** Hold the admission slot until a refused upgraded socket finishes closing. */
export async function closeRefusedRoomSocket(
  socket: WebSocket,
  error: unknown,
  schedule: RoomSchedule,
): Promise<void> {
  const closed = new Promise<void>((resolve) => {
    if (socket.readyState === socket.CLOSED) return resolve();
    socket.once("close", resolve);
  });
  const code =
    error instanceof RoomFullError
      ? CLOSE_ROOM_FULL
      : error instanceof RoomError
        ? REFUSAL_CODES.get(error.status)
        : undefined;
  socket.close(
    code ?? 4000,
    error instanceof RoomError ? error.message : "Room service unavailable",
  );
  if (socket.readyState !== socket.CLOSED)
    socket.once(
      "close",
      schedule(() => socket.terminate(), REFUSED_CLOSE_GRACE_MS),
    );
  await closed;
}
