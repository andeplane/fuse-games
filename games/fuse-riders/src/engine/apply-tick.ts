import { isRiderAvatarId } from "./avatar-id.js";
import {
  createGame,
  MAX_PLAYERS,
  RIDER_COLORS,
  sortedPlayers,
  type GameState,
  type InputIntent,
  type Phase,
  stepsPerTick,
} from "./game.js";
import type { BotController } from "./bot-controller.js";
import type { RoomSettings } from "./room-settings.js";
import {
  ACTION,
  AVATAR,
  COLOR,
  READY,
  foldPlayerEntries,
  intentOf,
  isManagementKind,
  neutralControls,
  type Entry,
  type HeldControls,
} from "./input-log.js";
import type { GameEvent, PlayerState } from "./state.js";
import { driveGameTick } from "./tick-driver.js";
import { applyManagement, resetGestures } from "./room-management.js";
import { successionOrder, memberListed, permitted } from "./room-authority.js";
export {
  successionOrder,
  memberListed,
  permitted,
  memberAway,
  memberConnected,
  delegate,
  actingCreator,
  roomManager,
} from "./room-authority.js";
export {
  RECLAIMABLE_PHASES,
  MAX_SPECTATORS,
  freeColor,
  repairedAvatar,
  reclaimable,
} from "./room-management.js";

/** Bump on any simulation change: peers on different rules never share a world. */
export const RULES = "fuse-p2p-60"; // 60: rounds seat up to eight, with larger arenas for seven or eight and checkpoint validation for their full scores. 59: round decisions freeze their elapsed simulation ticks for rating receipts. 58: a rider exists only until it dies (#188): the rider sweep cuts each step at the first trail, scenery, shell, blast, boundary or black-hole contact (shells, blasts, the boundary and cores now keep a contact time, `hazardContactTimes`), and settles rider contacts earliest first, so a rider ended by another cannot reach a third later in the same step; a shielded rider keeps its whole step. 57: a room seats six riders instead of five (`MAX_PLAYERS`): slots 0 to 5, a sixth AI name, six round places in the combat record (a five-place record from before is read with an empty sixth), and a sole survivor of six scores six. 56: a rider's step meets a moving piece (a car or a drifting wall) in the piece's own frame, from where it stood before its step less its step over the same time, so a car sweeping across the step mid-tick is met as one standing on it at the end is; standing scenery is met as before. 55: the `trains` map lays a new railway every round from the round's stream (`layRailway`): two to four winding loops, each the outline of a random blob of grid cells, kept a cell apart and clear of every spawn corridor, with five to seven trains of three to five cars at 5 to 7.5 units a tick; the tracks are state (`GameState.tracks`) and a car's `motion.track` indexes them. 54: portal warmup (`docs/design/portal-warmup.md`). 53: a bots-only endgame speeds up over time: 3 steps per log tick for 3 s after the last human goes out, then 4, 5 and 6 at 2 s intervals (`botsOnlySteps`); `MAX_STEPS_PER_TICK` is 6. 52: seeded spawn shuffle each round. 51: the robot is the AI riders' head and no human wears it: `AVATAR_IDS` gains `mushroom` in its place, a head a rider is given or asks for comes from `RIDER_AVATAR_IDS`, and an `AVATAR` entry naming the robot is refused like a taken one. Before this a human seated before the host added an AI took the robot — it was first in the order — and then shared it with every AI that joined. 50: fixed catalog obstacle variants on every scenery map; circular rocks across collision paths, radius-zero shell walls. 49: a rider renames itself over the seat it holds: a `JOIN` for a rider the room already seats now takes the name it carries instead of ignoring it, which is what lets the room be the join screen and the join card go (`docs/design/room-is-the-join-screen.md`). Names are not kept unique; colour and head are what tell riders apart. 48: a rider's colour and head are its own and unique in the room: ten `RIDER_COLORS` instead of five seat colours, a `COLOR` entry beside `AVATAR`, both refused when another rider already wears the choice, and a join that takes the lowest free colour and repairs a taken head. 47: a member may log its own presence: `PRESENCE false` about itself steps it away (its page is hidden) — its seat, round place and rating stay, its controls are neutral and its own entries unread, and it drops out of the succession order — and `PRESENCE true` about itself brings it back; folds and watchers carry the `away` mark. 46: the room passes to the rider in the next seat, not the lowest member id: succession ranks connected human riders by seat. 45: generation- and match-scoped ready votes start games and rematches deterministically.
// 43: the state takes the registries' shape (timed effects as `effects[]`, weapons as `armed[]`, Gun tracers in `tracers` rather than `bombs`, one fresh-round rider, no dead pickup, bomb or transit fields); every event and every view is unchanged. 42: the `drift` map (the wrapping board with a cross of walls on it that wanders like a screensaver logo) and the `trains` map (classic walls, trains round two loops of track): an obstacle may carry a `motion`, advanced by the `moveScenery` phase after `fitField`; `wall` and `train` obstacles stand through blasts and the overtime walls; scenery is met across open edges by riders and bullets, as trails are. 41: spectators are room members in the fold: SPECTATOR entries seat and free them, PRESENCE and LEAVE reach them, and they rank last in the succession order. 40: Target Bomb and the aim input are gone; Star drops by default. 39: the Gun fires on release, a held trigger steers its sight instead of the rider, and it drops more often (weight 400). 38: the clock keeps one rate; a bots-only endgame runs three simulation steps per log tick, and the room state counts its log tick apart from the game clock. 37: `rotate` visits the obstacle-free classic arena as well as the obstacle maps. 36: permanent Range pickup raises maximum bomb reach over three levels. 35: bomb aim bounce eases near both endpoints and holds maximum reach for 100 ms; bots target the shared curve. 34: dead and detached trails pause three seconds before shrinking. 33: Target Bomb has zero default spawn weight. 32: stable simulation ordering (slot/id players, id bombs, id pickups and obstacles, seat-ordered round ranking, PICKUP_TYPES weights). 31: holding the bomb button eases the rider down to half speed for up to a second. 30: the final round pauses for its own result, then MATCH_WINNER_TICKS more to name the match winner. 29: frozen round rating standings enter canonical state. 28: drunk stagger and drift (ADR-046). 27: wrap and cross maps.
export const BOT_NAMES = [
  "Ada",
  "Turing",
  "Hopper",
  "Nova",
  "Byte",
  "Pixel",
] as const;

export interface Fold extends HeldControls {
  generation: number;
  ready?: true;
  /**
   * The rider logged itself away (its page is hidden, ADR-047 §12): it keeps its seat and its place in every round, but
   * its controls stay neutral and its own entries are not read until it logs its return. Absent unless set, so the
   * canonical state of a room nobody stepped away from is what it was.
   */
  away?: true;
}
/** A member that watches: named and listed like a rider, but with no seat, no colour, no inputs and no place in the game. */
export interface Spectator {
  name: string;
  connected: boolean;
  generation: number;
  /** Logged itself away, as a rider can (`Fold.away`): still listed and never dropped as absent, but it manages nothing. */
  away?: true;
}
/** State at tick T is a pure fold of the seed and every entry with tick ≤ T. */
export interface RoomState {
  /**
   * The log tick this state has folded through: the tick of the last `applyTick`, and what entries, snapshots,
   * rollback, the stall rule and the shared clock count in. The game's own clock, `game.tick`, counts simulation steps
   * and is the one every rule inside the game reads (phase ends, fuses, the round timer, statistics).
   */
  tick: number;
  game: GameState;
  settings: RoomSettings;
  folds: Map<string, Fold>;
  bots: Set<string>;
  /** Watchers by member id. Never passed to `step`, the leaderboard or the match report: they are the room's, not the game's. */
  spectators: Map<string, Spectator>;
}
/** A member's entries for one tick from its current stream, plus any retired (older-generation) streams still replayable, oldest first. */
export interface StreamEntries {
  generation: number;
  entries: readonly Entry[];
  retired?: readonly { generation: number; entries: readonly Entry[] }[];
}

export function createRoomState(
  matchId: string,
  settings: RoomSettings,
): RoomState {
  const game = createGame(matchId, settings);
  return {
    tick: game.tick,
    game,
    settings,
    folds: new Map(),
    bots: new Set(),
    spectators: new Map(),
  };
}
export function freeSlot(game: GameState): number {
  for (let slot = 0; slot < MAX_PLAYERS; slot++)
    if (!sortedPlayers(game).some((player) => player.slot === slot))
      return slot;
  return -1;
}

/**
 * The inputs of a step after the first in one log tick: a rider holds what its fold holds, without the tick's bomb
 * commands (a press is one press), and a bot is asked again about the game as it now stands.
 */
function laterInputs(
  state: RoomState,
  game: Readonly<GameState>,
  first: ReadonlyMap<string, InputIntent>,
  bots: BotController,
): Map<string, InputIntent> {
  const inputs = new Map<string, InputIntent>();
  for (const id of first.keys()) {
    if (state.bots.has(id)) inputs.set(id, bots.input(game, id));
    else {
      const fold = state.folds.get(id);
      if (fold) inputs.set(id, intentOf(fold));
    }
  }
  return inputs;
}

/** Ready votes are accepted only before a race and after the complete results presentation. */
export const readyPhase = (
  game: Pick<GameState, "phase" | "tick" | "phaseEndsAtTick">,
): boolean =>
  game.phase === "lobby" ||
  (game.phase === "matchOver" && game.tick >= (game.phaseEndsAtTick ?? 0));

type Streams = ReadonlyMap<string, StreamEntries>;
function foldManagement(
  state: RoomState,
  creatorId: string,
  streams: Streams,
  tick: number,
) {
  const order = successionOrder(state, creatorId);
  // Everyone else listed is read after the order, for the entries only they may log about themselves: an away member's
  // return, and an absent member's step away (`permitted`).
  const others = [...state.game.players.keys(), ...state.spectators.keys()]
    .filter((id) => memberListed(state, id) && !order.includes(id))
    .sort();
  for (const manager of [...order, ...others]) {
    const stream = streams.get(manager);
    if (!stream) continue;
    // Management entries are not gated by generation: a returning creator's new stream must be able to log its own presence.
    for (const entry of [
      ...(stream.retired ?? []).flatMap((old) => old.entries),
      ...stream.entries,
    ]) {
      if (entry[1] !== tick || !isManagementKind(entry[2])) continue;
      // Delegation is re-evaluated per entry: the creator's own return revokes the acting creator mid-tick.
      if (!permitted(state, creatorId, manager, entry)) continue;
      applyManagement(state, entry, manager);
    }
  }
}

function playerEntries(
  stream: StreamEntries | undefined,
  fold: Fold,
  tick: number,
) {
  const source =
    stream === undefined
      ? undefined
      : stream.generation === fold.generation
        ? stream
        : stream.retired?.find((old) => old.generation === fold.generation);
  return source
    ? source.entries.filter(
        (entry) => entry[1] === tick && !isManagementKind(entry[2]),
      )
    : [];
}

function updateProfile(
  game: GameState,
  player: PlayerState,
  fold: Fold,
  entries: Entry[],
) {
  /** Whether no rider but this one wears `value`: the uniqueness rule behind the `AVATAR` and `COLOR` entries. */
  const free = (field: "color" | "avatarId", value: string): boolean =>
    !sortedPlayers(game).some(
      (other) => other.id !== player.id && other[field] === value,
    );
  for (const entry of entries) {
    // A head and a colour are the room's to keep unique, so a choice another rider already wears is a no-op rather
    // than a clash. Riders fold in seat order, so two riders reaching for the same one in a tick resolve the same
    // way on every replica: the rider in the lower seat takes it and the other keeps what it had.
    // The AI's head is not one a rider may ask for, so a request for it is refused exactly as a taken one is.
    if (
      entry[2] === AVATAR &&
      isRiderAvatarId(entry[3]) &&
      free("avatarId", entry[3])
    )
      player.avatarId = entry[3];
    if (entry[2] === COLOR) {
      const wanted = RIDER_COLORS[entry[3]];
      if (wanted !== undefined && free("color", wanted)) player.color = wanted;
    }
    if (
      entry[2] === READY &&
      entry[4] === game.matchId &&
      entry[5] === game.phase &&
      readyPhase(game)
    ) {
      if (entry[3]) fold.ready = true;
      else delete fold.ready;
    }
  }
}

function collectInputs(
  state: RoomState,
  streams: Streams,
  bots: BotController,
  tick: number,
) {
  const game = state.game;
  const inputs = new Map<string, InputIntent>();
  for (const player of sortedPlayers(game)) {
    if (state.bots.has(player.id)) {
      inputs.set(player.id, bots.input(game, player.id));
      continue;
    }
    const fold = state.folds.get(player.id);
    if (!fold) continue;
    // Absent or away: neutral controls, and nothing the member logs is read.
    if (!player.connected || fold.away) {
      delete fold.ready;
      Object.assign(fold, neutralControls());
      inputs.set(player.id, intentOf(fold));
      continue;
    }
    // Chosen after the management entries applied: a presence that switches the fold's generation takes this tick's input from the new stream.
    const entries = playerEntries(streams.get(player.id), fold, tick);
    updateProfile(game, player, fold, entries);
    inputs.set(player.id, foldPlayerEntries(fold, entries));
  }
  return inputs;
}

function startIfReady(state: RoomState, creatorId: string, tick: number) {
  const game = state.game;
  const connected = sortedPlayers(game).filter((player) => player.connected);
  // An away rider cannot vote (nothing it logs is read) and nothing waits on it: the others' votes decide.
  const humans = connected.filter(
    (player) =>
      !state.bots.has(player.id) && state.folds.get(player.id)?.away !== true,
  );
  if (
    readyPhase(game) &&
    connected.length >= 2 &&
    humans.length > 0 &&
    humans.every((player) => state.folds.get(player.id)?.ready)
  ) {
    applyManagement(
      state,
      [
        1,
        tick,
        ACTION,
        game.phase === "lobby" ? "start" : "rematch",
        `ready-${hashText(`${game.matchId}:${tick}`)}`,
      ],
      creatorId,
    );
  }
}

/**
 * Advance the room by one log tick, `state.tick + 1`, from the entries stamped with that tick. Management entries apply first, then each
 * player's entries fold into its held controls, then `driveGameTick`: the shared `step` and automatic round
 * progression. What is the room's and not the game's (folds, bot seats) follows what the driver reports.
 *
 * Not transactional, as it never was: if `step` throws (a `TickFault` naming the phase), `state` is left part-way
 * through the tick and the error reaches the caller. `phases` is the fault-injection seam of `step`, passed through
 * for tests.
 */
export function applyTick(
  state: RoomState,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries>,
  bots: BotController,
  phases?: readonly Phase[],
): GameEvent[] {
  const game = state.game,
    tick = state.tick + 1,
    // Decided on the state the previous tick left, before this tick's entries: the same count on every replica.
    steps = stepsPerTick(game, state.bots);
  foldManagement(state, creatorId, streams, tick);
  const inputs = collectInputs(state, streams, bots, tick);
  startIfReady(state, creatorId, tick);
  const driven = driveGameTick(game, inputs, state.settings, phases, {
    count: steps,
    later: (current) => laterInputs(state, current, inputs, bots),
  });
  for (const id of driven.removed) {
    state.folds.delete(id);
    state.bots.delete(id);
  }
  if (driven.roundStarted) resetGestures(state);
  state.tick = tick;
  return driven.events;
}

/** Canonical JSON of the whole room state: Map entries and object keys sorted, so insertion order never matters. */
export function canonicalRoomState(
  state: Omit<RoomState, "tick"> & { tick?: number },
): string {
  return JSON.stringify(
    {
      tick: state.tick,
      game: state.game,
      settings: state.settings,
      folds: state.folds,
      bots: [...state.bots].sort(),
      spectators: state.spectators,
    },
    (_key, value: unknown) => {
      if (value instanceof Map)
        return [...value].sort(([a], [b]) => (String(a) < String(b) ? -1 : 1));
      if (value instanceof Set) return [...value].sort();
      if (value && typeof value === "object" && !Array.isArray(value))
        return Object.fromEntries(
          Object.entries(value)
            .filter(([, item]) => item !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : 1)),
        );
      return value;
    },
  );
}
/** Diagnostic only: two 32-bit FNV-1a lanes over the canonical text, as 16 hex characters. */
export function hashRoomState(
  state: Omit<RoomState, "tick"> & { tick?: number },
): string {
  return hashText(canonicalRoomState(state));
}
export function hashText(text: string): string {
  let a = 0x811c9dc5,
    b = 0x9747b28c;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x01000193) >>> 0;
    b = (b ^ (b >>> 13)) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}
