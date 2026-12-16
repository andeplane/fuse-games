import {
  AddressBudget,
  digest,
  peerId,
  RoomError,
  validCode,
  validToken,
  type ReservePartyPoll,
  type RoomStore,
} from "fuse-network-be";
import {
  wireField,
  type PartyCommand,
  type PartySnapshot,
} from "fuse-network-protocol";
import { status } from "./party-status.js";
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

const ADMISSION_BURST = 32;
const MAX_REMEMBERED_MEMBERS = 2_048;
const CREATE_LIMIT = 30;
const FAILED_JOIN_LIMIT = 30;
const CHECK_WITHOUT_CHARGING = false;
const CODE_ATTEMPTS = 8;
const MAX_PARKED_POLLS = 12;
const MAX_POLLS_PER_ADDRESS = 6;
const POLL_TIMEOUT_MS = 12_000;
const PROVISION_ATTEMPTS = 4;

export type Rooms = Pick<
  RoomStore,
  "provisionPartyRoom" | "database" | "gameIds"
>;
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
interface PartyUpdate {
  code: string;
  id: string;
  command: PartyCommand;
  address: string;
  key: string;
}

const isSync = (
  command: PartyCommand,
): command is Extract<PartyCommand, { type: "sync" }> =>
  command.type === "sync";
const isCreate = (
  command: PartyCommand,
): command is Extract<PartyCommand, { type: "create" }> =>
  command.type === "create";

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

// Keep the envelope check separate from token validation. Arrays are objects
// without a token, so they follow the same unauthenticated path as {}.
const isObject = (value: unknown): value is object =>
  value !== null && typeof value === "object";

/** Only validate the routing fields here. updateParty checks payloads against live state. */
function validRoute(command: PartyCommand) {
  return (
    isObject(command) &&
    wireField.isString(command.type) &&
    commands.has(command.type) &&
    (!isSync(command) || Number.isSafeInteger(command.revision))
  );
}

function request(value: unknown): PartyRequest {
  if (!isObject(value))
    throw new RoomError(status.badRequest, "Invalid request");
  const { token, code, command } = value as Partial<PartyRequest>;
  if (!wireField.isString(token) || !validToken(token))
    throw new RoomError(status.unauthorized, "Invalid party token");
  if (!command || !validRoute(command))
    throw new RoomError(status.badRequest, "Invalid party command");
  if (isCreate(command)) return { code: "", token, command };
  if (!wireField.isString(code) || !validCode(code))
    throw new RoomError(status.badRequest, "Enter a six-character party code");
  return { token, code, command };
}

function live(p: StoredParty | undefined, now: number): StoredParty {
  if (!p || p.expiresAt <= now)
    throw new RoomError(status.notFound, "Party expired or not found");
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
    this.newAdmissions = new AddressBudget(env.now, ADMISSION_BURST, 1);
  }

  /** A cache hit only skips an extra quota read. Every operation still verifies
   * membership in the live party transaction. */
  private remember(key: string, expiresAt: number) {
    this.recentlyAdmitted.delete(key);
    if (this.recentlyAdmitted.size >= MAX_REMEMBERED_MEMBERS)
      this.recentlyAdmitted.delete(this.recentlyAdmitted.keys().next().value!);
    this.recentlyAdmitted.set(key, expiresAt);
  }

  private reserveCreation(address: string) {
    return this.rooms.database.allowance(
      digest("party:" + address),
      this.env.now(),
      CREATE_LIMIT,
    );
  }
  private async create(guest: { name: string; id: string }, address: string) {
    if (!(await this.reserveCreation(address)))
      throw new RoomError(
        status.rateLimited,
        "Party creation limit. Try again later.",
      );
    for (let i = 0; i < CODE_ATTEMPTS; i++) {
      const { code } = this.env.draw();
      const created = await this.parties.transact(code, (existing) => {
        const now = this.env.now();
        if (existing && existing.expiresAt > now) return { result: undefined };
        const party = createParty(code, guest, now);
        return { save: party, result: party };
      });
      if (created) return created;
    }
    throw new RoomError(status.unavailable, "Party codes busy. Try again.");
  }

  /** Long polling: Firebase can notify whichever gateway holds this request. */
  private wait(
    p: StoredParty,
    { member, address }: { member: string; address: string },
    signal?: AbortSignal,
  ): Promise<StoredParty> {
    // No parked request can spend a pending socket admission or the spare
    // HTTP allowance. At capacity the client receives a paced short poll.
    if (
      this.waiting.size >= MAX_PARKED_POLLS ||
      this.waiting.has(member) ||
      [...this.waiting.values()].filter((v) => v === address).length >=
        MAX_POLLS_PER_ADDRESS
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
          if (!next) reject(new RoomError(status.notFound, "Party expired"));
          else if (next.revision !== p.revision) resolve(next);
        },
        reject,
      );
      cancel = this.env.schedule(finish, POLL_TIMEOUT_MS);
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
    for (let i = 0; i <= PROVISION_ATTEMPTS; i++) {
      if (!isMember(party, id))
        throw new RoomError(status.forbidden, "Join the party first");
      if (!party.active || party.active.provisioned)
        return snapshot(party, id, this.env.now());
      if (i === PROVISION_ATTEMPTS) break;

      party = await this.provisionAttempt(party, party.active.attempt);
    }
    throw new RoomError(status.unavailable, "Game rooms busy. Retry shortly.");
  }

  private async provisionAttempt(party: StoredParty, attempt: string) {
    let redraw: PartyDraw | undefined;
    try {
      await this.provision(party);
    } catch (error) {
      if (
        !(error instanceof RoomError) ||
        (error.status !== status.conflict && error.status !== status.gone)
      )
        throw error;
      redraw = this.env.draw();
    }
    // Before releasing credentials, persist that this incarnation has been
    // issued. A new gateway must never recreate an expired world under an
    // attempt for which the party might have already collected votes.
    return this.parties.transact(party.code, (stored) => {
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

  private transact({ code, id, command }: PartyUpdate, draw: PartyDraw) {
    return this.parties.transact(code, (stored) => {
      const now = this.env.now();
      const p = live(stored, now);
      const before = p.revision;
      const renew = updateParty(p, id, command, draw, now);
      if (
        (command.type === "config" || command.type === "start") &&
        p.config.picks.some((pick) => !this.rooms.gameIds.has(pick.gameId))
      )
        throw new RoomError(
          status.badRequest,
          "Game unavailable on this server",
        );
      return {
        ...(renew || before !== p.revision ? { save: p } : {}),
        result: p,
      };
    });
  }

  private update(input: PartyUpdate) {
    // A known member must be able to park its sync request immediately after
    // the transaction resolves, before the next revision can be published.
    const known =
      (this.recentlyAdmitted.get(input.key) ?? -Infinity) > this.env.now();
    return known ? this.transact(input, this.env.draw()) : this.admit(input);
  }

  private async admit(input: PartyUpdate) {
    const { address } = input;
    const admission = digest("party-admission:" + address);
    if (
      !this.newAdmissions.take(address) ||
      !(await this.rooms.database.allowance(
        admission,
        this.env.now(),
        FAILED_JOIN_LIMIT,
        CHECK_WITHOUT_CHARGING,
      ))
    )
      throw new RoomError(
        status.rateLimited,
        "Too many unsuccessful joins. Try later.",
      );

    // Firestore can retry the callback. Keep the same draw on every invocation.
    const draw = this.env.draw();
    try {
      return await this.transact(input, draw);
    } catch (error) {
      if (
        error instanceof RoomError &&
        (error.status === status.notFound || error.status === status.forbidden)
      )
        await this.rooms.database.allowance(
          admission,
          this.env.now(),
          FAILED_JOIN_LIMIT,
        );
      throw error;
    }
  }

  async run(
    raw: unknown,
    address: string,
    signal?: AbortSignal,
  ): Promise<PartySnapshot> {
    const { token, command, code } = request(raw);
    const id = peerId(token);
    if (isCreate(command)) {
      const created = await this.create({ name: command.name, id }, address);
      this.remember(created.code + id, created.expiresAt);
      return snapshot(created, id, this.env.now());
    }
    const key = code + id;

    let party = await this.update({ code, id, command, address, key });
    if (command.type === "leave") {
      this.recentlyAdmitted.delete(key);
      const view = snapshot(party, id, this.env.now());
      delete view.assignment;
      return view;
    }
    this.remember(key, party.expiresAt);
    if (
      isSync(command) &&
      command.revision === party.revision &&
      (!party.active || party.active.provisioned)
    )
      party = live(
        await this.wait(party, { member: key, address }, signal),
        this.env.now(),
      );
    return this.assigned(party, id);
  }
}
