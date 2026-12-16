import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import {
  AddressBudget,
  digest,
  generateRoomCode,
  peerId,
  RoomError,
  validCode,
  validToken,
  type HttpExtension,
  type ReservePartyPoll,
  type RoomStore,
} from "fuse-network-be";
import type { PartyCommand, PartySnapshot } from "fuse-network-protocol";
import type { PartyDatabase } from "./party-database.js";
import {
  childToken,
  createParty,
  isMember,
  snapshot,
  updateParty,
  type PartyDraw,
  type StoredParty,
} from "./party-state.js";

type Rooms = Pick<RoomStore, "provisionPartyRoom" | "database" | "gameIds">;
interface PartyRequest {
  token: string;
  code: string;
  command: PartyCommand;
}
interface PartyEnvironment {
  now(): number;
  draw(): PartyDraw;
  schedule(fn: () => void, ms: number): () => void;
  reservePartyPoll: ReservePartyPoll;
}

const commands: ReadonlySet<string> = new Set<PartyCommand["type"]>([
  "create",
  "join",
  "sync",
  "config",
  "home",
  "ready",
  "start",
  "report",
  "retry",
  "next",
  "lobby",
  "leave",
]);

function request(value: unknown): PartyRequest {
  if (!value || typeof value !== "object")
    throw new RoomError(400, "Invalid request");
  const { token, code, command } = value as Partial<PartyRequest>;
  if (typeof token !== "string" || !validToken(token))
    throw new RoomError(401, "Invalid party token");
  if (
    !command ||
    typeof command !== "object" ||
    typeof command.type !== "string" ||
    !commands.has(command.type) ||
    (command.type === "sync" && !Number.isSafeInteger(command.revision))
  )
    throw new RoomError(400, "Invalid party command");
  if (command.type === "create") return { code: "", token, command };
  if (typeof code !== "string" || !validCode(code))
    throw new RoomError(400, "Enter a six-character party code");
  return { token, code, command };
}

function live(p: StoredParty | undefined, now: number): StoredParty {
  if (!p || p.expiresAt <= now)
    throw new RoomError(404, "Party expired or not found");
  return p;
}

export class PartyService {
  private readonly provisioning = new Map<string, Promise<void>>();
  private readonly waiting = new Map<string, string>();
  private readonly recentlyAdmitted = new Map<string, number>();
  private readonly newAdmissions: AddressBudget;
  constructor(
    private readonly parties: PartyDatabase,
    private readonly rooms: Rooms,
    private readonly env: PartyEnvironment,
  ) {
    this.newAdmissions = new AddressBudget(env.now, 32, 1);
  }

  /** A cache hit only skips an extra quota read. Every operation still verifies
   * membership in the live party transaction. */
  private remember(key: string, expiresAt: number) {
    this.recentlyAdmitted.delete(key);
    if (this.recentlyAdmitted.size >= 2_048)
      this.recentlyAdmitted.delete(this.recentlyAdmitted.keys().next().value!);
    this.recentlyAdmitted.set(key, expiresAt);
  }

  private async create(name: string, id: string, address: string) {
    if (
      !(await this.rooms.database.allowance(
        digest("party:" + address),
        this.env.now(),
        30,
      ))
    )
      throw new RoomError(429, "Party creation limit. Try again later.");
    for (let i = 0; i < 8; i++) {
      const { code } = this.env.draw();
      const created = await this.parties.transact(code, (existing) => {
        const now = this.env.now();
        if (existing && existing.expiresAt > now) return { result: undefined };
        const party = createParty(code, { id, name }, now);
        return { save: party, result: party };
      });
      if (created) return created;
    }
    throw new RoomError(503, "Party codes busy. Try again.");
  }

  /** Long polling: Firebase can notify whichever gateway holds this request. */
  private wait(
    p: StoredParty,
    member: string,
    address: string,
    signal?: AbortSignal,
  ): Promise<StoredParty> {
    // No parked request can spend a pending socket admission or the spare
    // HTTP allowance. At capacity the client receives a paced short poll.
    if (
      this.waiting.size >= 12 ||
      this.waiting.has(member) ||
      [...this.waiting.values()].filter((v) => v === address).length >= 6
    )
      return Promise.resolve(p);
    const release = this.env.reservePartyPoll();
    if (!release) return Promise.resolve(p);
    this.waiting.set(member, address);
    let stop: (() => void) | undefined, cancel: (() => void) | undefined;
    let finish: () => void;
    return new Promise<StoredParty>((resolve, reject) => {
      finish = () => resolve(p);
      stop = this.parties.watch(
        p.code,
        (next) => {
          if (!next) reject(new RoomError(404, "Party expired"));
          else if (next.revision !== p.revision) resolve(next);
        },
        reject,
      );
      cancel = this.env.schedule(finish, 12_000);
      if (signal?.aborted) finish();
      else signal?.addEventListener("abort", finish, { once: true });
    }).finally(() => {
      this.waiting.delete(member);
      release();
      stop?.();
      cancel?.();
      signal?.removeEventListener("abort", finish);
    });
  }

  /** The transaction reserves the assignment first. Any responder can finish
   * the same idempotent provision after a crash or a lost HTTP acknowledgement. */
  private async provision(p: StoredParty) {
    const a = p.active;
    if (!a) return;
    const existing = this.provisioning.get(a.attempt);
    if (existing) return existing;
    const ids = p.players.map((m) => m.id);
    if (p.config.shared && p.tvId) ids.push(p.tvId);
    const promise = this.rooms.provisionPartyRoom(
      a.code,
      a.attempt,
      a.pick.gameId,
      childToken(a, a.hostId),
      ids.map((id) => peerId(childToken(a, id))),
    );
    this.provisioning.set(a.attempt, promise);
    try {
      await promise;
    } finally {
      this.provisioning.delete(a.attempt);
    }
  }

  private async assigned(
    party: StoredParty,
    id: string,
  ): Promise<PartySnapshot> {
    for (let i = 0; i <= 4; i++) {
      if (!isMember(party, id))
        throw new RoomError(403, "Join the party first");
      if (!party.active || party.active.provisioned)
        return snapshot(party, id, this.env.now());
      if (i === 4) break;
      const attempt = party.active.attempt;
      let redraw: PartyDraw | undefined;
      try {
        await this.provision(party);
      } catch (error) {
        if (!(error instanceof RoomError) || ![409, 410].includes(error.status))
          throw error;
        redraw = this.env.draw();
      }
      // Before releasing credentials, persist that this incarnation has been
      // issued. A new gateway must never recreate an expired world under an
      // attempt for which the party might have already collected votes.
      party = await this.parties.transact(party.code, (stored) => {
        const current = live(stored, this.env.now());
        if (current.active?.attempt !== attempt || current.active.provisioned)
          return { result: current };
        if (redraw) {
          Object.assign(current.active, redraw);
          current.revision++;
        } else current.active.provisioned = true;
        return { save: current, result: current };
      });
    }
    throw new RoomError(503, "Game rooms busy. Retry shortly.");
  }

  async run(
    raw: unknown,
    address: string,
    signal?: AbortSignal,
  ): Promise<PartySnapshot> {
    const { token, command, code } = request(raw);
    const id = peerId(token);
    if (command.type === "create") {
      const created = await this.create(command.name, id, address);
      this.remember(created.code + id, created.expiresAt);
      return snapshot(created, id, this.env.now());
    }
    const key = code + id;
    const known =
      (this.recentlyAdmitted.get(key) ?? -Infinity) > this.env.now();
    const admission = digest("party-admission:" + address);
    if (
      !known &&
      (!this.newAdmissions.take(address) ||
        !(await this.rooms.database.allowance(
          admission,
          this.env.now(),
          30,
          false,
        )))
    )
      throw new RoomError(429, "Too many unsuccessful joins. Try later.");
    // Firestore can retry the callback. Keep the same draw on every invocation.
    const draw = this.env.draw();
    let party: StoredParty;
    try {
      party = await this.parties.transact(code, (stored) => {
        const now = this.env.now();
        const p = live(stored, now);
        const before = p.revision;
        const renew = updateParty(p, id, command, draw, now);
        if (
          (command.type === "config" || command.type === "start") &&
          p.config.picks.some((pick) => !this.rooms.gameIds.has(pick.gameId))
        )
          throw new RoomError(400, "Game unavailable on this server");
        return {
          ...(renew || before !== p.revision ? { save: p } : {}),
          result: p,
        };
      });
    } catch (error) {
      if (
        !known &&
        error instanceof RoomError &&
        (error.status === 404 || error.status === 403)
      )
        await this.rooms.database.allowance(admission, this.env.now(), 30);
      throw error;
    }
    if (command.type === "leave") {
      this.recentlyAdmitted.delete(key);
      const view = snapshot(party, id, this.env.now());
      delete view.assignment;
      return view;
    }
    this.remember(key, party.expiresAt);
    if (
      command.type === "sync" &&
      command.revision === party.revision &&
      (!party.active || party.active.provisioned)
    )
      party = live(
        await this.wait(party, key, address, signal),
        this.env.now(),
      );
    return this.assigned(party, id);
  }
}

async function readRequest(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  const timeout = setTimeout(
    () => req.destroy(new RoomError(408, "Party request timed out")),
    10_000,
  );
  try {
    for await (const chunk of req as AsyncIterable<Buffer>) {
      bytes += chunk.length;
      if (bytes > 12_288) throw new RoomError(413, "Party request too large");
      chunks.push(chunk);
    }
  } finally {
    clearTimeout(timeout);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RoomError(400, "Invalid party request");
  }
}

export function partyHttp(
  parties: PartyDatabase,
  rooms: Rooms,
  now: () => number,
  reservePartyPoll: ReservePartyPoll,
): HttpExtension {
  const budget = new AddressBudget(now, 120, 12);
  const service = new PartyService(parties, rooms, {
    now,
    reservePartyPoll,
    draw: () => ({
      code: generateRoomCode(),
      secret: randomBytes(32).toString("hex"),
      attempt: randomBytes(16).toString("hex"),
    }),
    schedule: (fn, ms) => {
      const timer = setTimeout(fn, ms);
      return () => clearTimeout(timer);
    },
  });
  return {
    async handle(req, res, address) {
      if (new URL(req.url ?? "/", "http://party").pathname !== "/api/party")
        return false;
      if (req.method !== "POST") throw new RoomError(405, "Use POST");
      if (!budget.take(address))
        throw new RoomError(429, "Too many party requests. Try again shortly.");
      const controller = new AbortController();
      const close = () => controller.abort();
      res.once("close", close);
      try {
        const reply = await service.run(
          await readRequest(req),
          address,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          res.writeHead(200, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          });
          res.end(JSON.stringify(reply));
        }
      } finally {
        res.off("close", close);
      }
      return true;
    },
  };
}
