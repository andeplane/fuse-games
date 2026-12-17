import {
  validPick,
  validRoomCode,
  type PartyAssignment,
  type PartyReceipt,
} from "fuse-network-fe";
import { validPlayerName } from "fuse-platform/player-name";
import type { Session } from "./room-session.js";

export type {
  PartyAssignment,
  PartyPick,
  PartyReceipt,
  PartySeat,
} from "fuse-network-fe";

/** Only a same-origin parent can supply the private, per-attempt credential. */
export interface PartyFrame {
  readonly location: Pick<Location, "search" | "origin">;
  readonly parent: {
    readonly location: Pick<Location, "origin">;
    readonly __fusePartyAssignment?: unknown;
  };
}

const peer = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{24}$/.test(id);

function validCredential(a: Partial<PartyAssignment>, code: string) {
  return !(
    typeof a.code !== "string" ||
    a.code !== code ||
    !validRoomCode(code) ||
    typeof a.token !== "string" ||
    !/^[0-9a-f]{64}$/.test(a.token) ||
    typeof a.attempt !== "string" ||
    !/^[0-9a-f]{32}$/.test(a.attempt) ||
    typeof a.round !== "number" ||
    !Number.isSafeInteger(a.round) ||
    a.round < 1
  );
}
function validDevice(a: Partial<PartyAssignment>) {
  return !(
    typeof a.host !== "boolean" ||
    typeof a.shared !== "boolean" ||
    typeof a.display !== "boolean" ||
    (a.display && (a.host || !a.shared)) ||
    (a.shared ? !peer(a.displayPeerId) : a.displayPeerId !== undefined)
  );
}
function validSeat(seat: AssignedSeat) {
  return (
    !!seat &&
    peer(seat.id) &&
    peer(seat.peerId) &&
    validPlayerName(seat.name) &&
    Number.isInteger(seat.slot) &&
    seat.slot >= 0
  );
}
function validSeats(a: Partial<PartyAssignment>, gameId: string) {
  if (
    !Array.isArray(a.seats) ||
    !validPick(a.pick, a.seats.length) ||
    a.pick.gameId !== gameId
  )
    return false;
  const ids = new Set<string>();
  const peers = new Set<string>();
  const slots = new Set<number>();
  for (const seat of a.seats) {
    if (
      !validSeat(seat) ||
      seat.slot >= a.seats.length ||
      ids.has(seat.id) ||
      peers.has(seat.peerId) ||
      slots.has(seat.slot) ||
      seat.peerId === a.displayPeerId
    )
      return false;
    ids.add(seat.id);
    peers.add(seat.peerId);
    slots.add(seat.slot);
  }
  return true;
}

export function validAssignment(
  raw: unknown,
  gameId: string,
  code: string,
): raw is PartyAssignment {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const a = raw as Partial<PartyAssignment>;
  if (!validCredential(a, code) || !validDevice(a)) return false;
  return validSeats(a, gameId);
}

export function partyGameSession(
  gameId: string,
  frame: PartyFrame | undefined = typeof window === "undefined"
    ? undefined
    : window,
): PartyAssignment | undefined {
  if (!frame || frame.parent === frame) return;
  const query = new URLSearchParams(frame.location.search);
  if (query.get("party") !== "1" || query.get("solo") === "1") return;
  const code = query.get("room")?.trim().toUpperCase();
  if (!code) return;
  try {
    if (frame.parent.location.origin !== frame.location.origin) return;
    const assignment = frame.parent.__fusePartyAssignment;
    if (validAssignment(assignment, gameId, code)) return assignment;
  } catch {
    // Cross-origin and sandboxed frames cannot read the parent's location.
    return;
  }
}

export function partyRoomSession(
  assignment: PartyAssignment,
): Extract<Session, { kind: "room" }> {
  return {
    kind: "room",
    code: assignment.code,
    token: assignment.token,
    role: assignment.display ? "display" : assignment.host ? "host" : "joiner",
  };
}

/** Only the confirmed round counts. Use child peer ids for human players. */
export interface PartyGameResult {
  elapsedMs: number;
  places: readonly { id: string; place: number }[];
}

export function partyTeamResult(
  elapsedMs: number,
  humans: readonly { id: string; won: boolean }[],
): PartyGameResult {
  const winners = humans.filter((player) => player.won).length;
  return {
    elapsedMs,
    places: humans.map(({ id, won }) => ({ id, place: won ? 1 : winners + 1 })),
  };
}

export interface PartyGameRuntime {
  readonly managing: boolean;
  readonly partyStage: string;
  command(
    command:
      | { type: "join"; name: string; slot: number }
      | { type: "action"; action: "start" },
  ): boolean;
  partyStatus(displayPeerId?: string): {
    stage: string;
    seats: readonly {
      id: string;
      slot: number;
      connected: boolean;
      bot: boolean;
      watcher?: boolean;
    }[];
    self: string;
    tick: number;
    displayReady?: boolean;
    canStart?: boolean;
  };
}

export type PartyGameMessage =
  | { type: "fuse-party-running"; attempt: string }
  | { type: "fuse-party-result"; receipt: PartyReceipt }
  | { type: "fuse-party-error"; attempt: string; message: string };

export interface PartyGameDriver {
  tick(runtime: PartyGameRuntime, result?: PartyGameResult): void;
  error(message: string): void;
}

function sendToParent(message: PartyGameMessage) {
  window.parent.postMessage(message, window.location.origin);
}

function receiptFor(
  { attempt, seats }: PartyAssignment,
  result: PartyGameResult,
): PartyReceipt | undefined {
  const { elapsedMs, places } = result;
  if (
    !Number.isSafeInteger(elapsedMs) ||
    elapsedMs < 1 ||
    elapsedMs > 3_600_000 ||
    places.length !== seats.length ||
    !places.some((p) => p.place === 1)
  )
    return;
  const receipt: PartyReceipt = { attempt, elapsedMs, places: [] };
  for (const { id, peerId } of seats) {
    const ranked = places.find((p) => p.id === peerId);
    if (
      !ranked ||
      !Number.isInteger(ranked.place) ||
      ranked.place < 1 ||
      ranked.place > seats.length
    )
      return;
    receipt.places.push({ id, place: ranked.place });
  }
  return receipt;
}

type PartyStatus = ReturnType<PartyGameRuntime["partyStatus"]>;
type AssignedSeat = PartyAssignment["seats"][number];
function matchingRoster(
  seats: PartyAssignment["seats"],
  players: PartyStatus["seats"],
) {
  return !players.some(
    (p) => !seats.some((s) => s.peerId === p.id && s.slot === p.slot && !p.bot),
  );
}
function lobbyCommands(
  { seats, shared }: Pick<PartyAssignment, "seats" | "shared">,
  error: PartyGameDriver["error"],
) {
  let nextJoin = 0;
  let nextStart = 0;
  return {
    reset() {
      nextJoin = nextStart = 0;
    },
    update(
      runtime: PartyGameRuntime,
      lobby: {
        status: PartyStatus;
        self: string;
        tick: number;
        mine: AssignedSeat;
      },
    ) {
      const { status, self, tick, mine } = lobby;
      const players = status.seats.filter((seat) => !seat.watcher);
      if (!matchingRoster(seats, players))
        return error("The room seats do not match the party.");
      if (!players.some((p) => p.id === self)) {
        if (tick >= nextJoin) {
          nextJoin = tick + 20;
          runtime.command({ type: "join", name: mine.name, slot: mine.slot });
        }
        return;
      }
      if (
        runtime.managing &&
        tick >= nextStart &&
        status.canStart !== false &&
        (!shared || status.displayReady) &&
        seats.every((s) =>
          players.some((p) => p.id === s.peerId && p.connected),
        )
      ) {
        nextStart = tick + 20;
        runtime.command({ type: "action", action: "start" });
      }
    },
  };
}

function partySteps(
  assignment: PartyAssignment,
  send: (message: PartyGameMessage) => void,
) {
  const { attempt, display, seats, shared } = assignment;
  let running = false;
  let reported = false;
  let lastError: string | undefined;
  const error = (message: string) => {
    if (reported || lastError === message) return;
    lastError = message;
    send({ type: "fuse-party-error", attempt, message });
  };
  const lobby = lobbyCommands({ seats, shared }, error);
  const runningFrame = (result: PartyGameResult | undefined) => {
    if (!running) {
      running = true;
      lastError = undefined;
      send({ type: "fuse-party-running", attempt });
    }
    if (!result || display) return;
    const receipt = receiptFor(assignment, result);
    if (!receipt)
      return error("The game could not confirm the party standings.");
    reported = true;
    send({ type: "fuse-party-result", receipt });
  };
  return {
    error,
    lobby,
    runningFrame,
    get reported() {
      return reported;
    },
    get running() {
      return running;
    },
    rollback() {
      running = false;
      lobby.reset();
      error("Reconnecting to the round…");
    },
  };
}
/** One instance per child room. Only the applied roster can unlock start.
 * A command being queued is not evidence that it reached the room. */
export function createPartyGame(
  assignment: PartyAssignment | undefined,
  send: (message: PartyGameMessage) => void = sendToParent,
): PartyGameDriver | undefined {
  if (!assignment) return;
  const { display, displayPeerId, seats } = assignment;
  const steps = partySteps(assignment, send);
  const { error, lobby, runningFrame } = steps;
  return {
    error,
    tick(runtime, result) {
      // A predicted start can roll back. Check the stage every frame but
      // only read the roster again for a restored lobby or a result.
      if (
        steps.reported ||
        (steps.running &&
          (display || !result) &&
          runtime.partyStage !== "lobby")
      )
        return;
      const status = runtime.partyStatus(displayPeerId);
      const { stage, self, tick } = status;
      if (!self) return;
      const mine = seats.find((seat) => seat.peerId === self);
      if (display ? self !== displayPeerId : !mine) {
        return error("This device is not assigned to the round.");
      }
      if (stage === "lobby") {
        if (steps.running) {
          steps.rollback();
        }
        if (!mine) return;
        return lobby.update(runtime, { status, self, tick, mine });
      }
      if (stage !== "running" && stage !== "between" && stage !== "over")
        return;
      runningFrame(result);
    },
  };
}
