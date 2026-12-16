import type { Outcome, StructureKind, World } from "../engine/types.js";

/** Interface feedback, played directly by the app as the player acts. */
export const UI_CUES = [
  "select",
  "panel",
  "back",
  "toggle",
  "cancel",
  "invalid",
] as const;
/** Match events, derived from each resolved tick's outcomes. */
export const EVENT_CUES = [
  "matchStart",
  "zap",
  "artillery",
  "spore",
  "attack",
  "shield",
  "alarm",
  "destroy",
  "lost",
  "eliminated",
  "place",
  "dispatch",
  "build",
  "stall",
  "researchStart",
  "research",
  "powerupSpawn",
  "powerup",
  "powerupRival",
  "dominating",
  "threat",
  "dominanceBroken",
  "victory",
  "defeat",
  "draw",
] as const;
export type SoundCue = (typeof UI_CUES)[number] | (typeof EVENT_CUES)[number];

/** One cue from a tick, with the board cells it happened at (if any). */
export interface CueEvent {
  cue: SoundCue;
  cells: number[];
}
/** Most cells kept per cue and tick; the loudest of them is heard. */
const CELLS_PER_CUE = 8;
/** A local structure being hit sounds the alarm at most this often (8 s). */
export const ALARM_TICKS = 160;

const WEAPON_CUES: Partial<Record<StructureKind, SoundCue>> = {
  tower: "zap",
  siege: "artillery",
  spore: "spore",
};

interface CueRule {
  cue: SoundCue;
  audience?: "player" | "player-or-spectator";
  cell?: true;
}

const OUTCOME_CUES: ReadonlyMap<Outcome["type"], CueRule> = new Map<
  Outcome["type"],
  CueRule
>([
  ["shielded", { cue: "shield", cell: true }],
  ["eliminated", { cue: "eliminated", cell: true }],
  ["dominanceBroken", { cue: "dominanceBroken" }],
  ["researched", { cue: "research", audience: "player-or-spectator" }],
  ["researchStarted", { cue: "researchStart", audience: "player" }],
  ["constructed", { cue: "build", cell: true }],
  ["queued", { cue: "place", audience: "player", cell: true }],
  ["dispatched", { cue: "dispatch", audience: "player", cell: true }],
  ["rejected", { cue: "invalid", audience: "player" }],
  ["stalled", { cue: "stall", audience: "player", cell: true }],
  ["dropped", { cue: "stall", audience: "player", cell: true }],
]);

const CUE_ORDER = [...EVENT_CUES, ...UI_CUES];

type Structures = Map<number, { ownerId: string; kind: StructureKind }>;
interface Board {
  world: Readonly<World>;
  previous: Structures;
  standing: Structures;
}
function collectCues(local: string) {
  const cues = new Map<SoundCue, number[]>();
  const add = (cue: SoundCue, cell?: number) => {
    const cells = cues.get(cue) ?? [];
    if (cell !== undefined && cells.length < CELLS_PER_CUE) cells.push(cell);
    cues.set(cue, cells);
  };
  // Results a spectator also enjoys; personal feedback is only the player's.
  const mine = (playerId: string) => !local || playerId === local;
  const own = (playerId: string) => !!local && playerId === local;

  function events() {
    // A rejected command reuses the interface's "invalid" cue.
    return CUE_ORDER.filter((cue) => cues.has(cue)).map((cue) => ({
      cue,
      cells: cues.get(cue)!,
    }));
  }
  return { add, own, mine, cues, events };
}
type Batch = ReturnType<typeof collectCues>;

function damageCue(
  { world, standing, previous }: Board,
  local: string,
  e: Outcome,
  batch: Batch,
  alarmAt: number,
) {
  const { add } = batch;
  const ownerAt = (cell: number | undefined) =>
    cell === undefined
      ? undefined
      : (standing.get(cell)?.ownerId ??
        previous.get(cell)?.ownerId ??
        world.players.find((p) => p.queue.some((j) => j.cell === cell))?.id);
  const shooter =
    e.fromCell === undefined
      ? undefined
      : (standing.get(e.fromCell)?.kind ?? previous.get(e.fromCell)?.kind);
  add((shooter && WEAPON_CUES[shooter]) || "attack", e.fromCell ?? e.cell);
  if (
    local &&
    e.playerId !== local &&
    ownerAt(e.cell) === local &&
    world.tick - alarmAt >= ALARM_TICKS
  ) {
    alarmAt = world.tick;
    add("alarm", e.cell);
  }

  return alarmAt;
}

function collectOutcomes(
  board: Board,
  local: string,
  batch: Batch,
  alarmAt: number,
) {
  const { world } = board;
  const { add, own, mine } = batch;
  for (const e of world.outcomes) {
    const rule = OUTCOME_CUES.get(e.type);
    if (rule) {
      const heard =
        rule.audience === "player"
          ? own(e.playerId)
          : rule.audience !== "player-or-spectator" || mine(e.playerId);
      if (heard) add(rule.cue, rule.cell ? e.cell : undefined);
      continue;
    }
    switch (e.type) {
      case "damage":
        alarmAt = damageCue(board, local, e, batch, alarmAt);
        break;
      case "destroyed":
        add(own(e.playerId) ? "lost" : "destroy", e.cell);
        break;
      case "claimed":
        add(mine(e.playerId) ? "powerup" : "powerupRival", e.cell);
        break;
      case "dominating":
        add(mine(e.playerId) ? "dominating" : "threat");
        break;
    }
  }

  return alarmAt;
}

function recoverLosses(
  { world, standing, previous }: Board,
  alive: Set<string>,
  { add, own, cues }: Batch,
) {
  // Recover the losses that matter from the board itself.
  for (const [cell, { ownerId }] of previous)
    if (
      !standing.has(cell) &&
      !cues.get("destroy")?.includes(cell) &&
      !cues.get("lost")?.includes(cell)
    )
      add(own(ownerId) ? "lost" : "destroy", cell);
  if (
    world.players.some((p) => alive.has(p.id) && !p.alive) &&
    !cues.has("eliminated")
  )
    add("eliminated");
}
function spawnCues(
  world: Readonly<World>,
  powerupSerial: number,
  { add }: Batch,
) {
  const spawned = world.powerupSerial - powerupSerial;
  if (spawned > 0)
    for (const p of world.powerups.slice(-spawned)) add("powerupSpawn", p.cell);
}
/**
 * Bounded event cues: one entry per cue and tick, in a fixed order. Identical
 * ticks and checkpoint rewinds never replay a burst, and a match joined part
 * way through does not play its opening.
 */
export function createCueTracker() {
  let match = "";
  let tick = -1;
  let heardThrough = -1;
  let ended = false;
  let alarmAt = -Infinity;
  let powerupSerial = 0;
  // Owner and kind of every structure on the previous tick, so a destroyed
  // cell can still say whose it was and what fired from it.
  let previous: Structures = new Map();
  let alive = new Set<string>();
  const remember = (world: Readonly<World>, standing: typeof previous) => {
    previous = standing;
    alive = new Set(world.players.filter((p) => p.alive).map((p) => p.id));
    powerupSerial = world.powerupSerial;
  };
  const finish = (
    world: Readonly<World>,
    local: string,
  ): SoundCue | undefined => {
    if (!world.finished || ended) return;
    ended = true;
    // A draw is nobody's defeat. Spectators hear the last blows.
    if (!local) return;
    return world.winnerId === null
      ? "draw"
      : world.winnerId === local
        ? "victory"
        : "defeat";
  };
  function startMatch(
    world: Readonly<World>,
    standing: Structures,
  ): CueEvent[] {
    match = world.matchId;
    tick = world.tick;
    heardThrough = world.tick;
    ended = world.finished;
    alarmAt = -Infinity;
    remember(world, standing);
    // Only a match seen from its first seconds gets an opening sting.
    return !world.finished && world.tick < 40
      ? [{ cue: "matchStart", cells: [] }]
      : [];
  }
  function advance(
    world: Readonly<World>,
    local: string,
    standing: Structures,
  ): CueEvent[] {
    // A frame can skip ticks (a background tab catching up, an online
    // resync); only the newest tick's outcomes are visible then.
    const skipped = world.tick - tick > 1;
    tick = world.tick;
    heardThrough = world.tick;

    const batch = collectCues(local);
    const board = { world, standing, previous };
    alarmAt = collectOutcomes(board, local, batch, alarmAt);
    if (skipped) recoverLosses(board, alive, batch);
    spawnCues(world, powerupSerial, batch);
    remember(world, standing);

    const result = finish(world, local);

    if (result) batch.add(result);
    return batch.events();
  }
  return (world: Readonly<World>, local: string): CueEvent[] => {
    const standing = new Map(
      world.structures.map((s) => [
        s.cell,
        { ownerId: s.ownerId, kind: s.kind },
      ]),
    );
    if (world.matchId !== match) return startMatch(world, standing);
    if (world.tick <= heardThrough) {
      // Keep attribution current while replay catches up, without replaying
      // heard cues or resetting alarm/result suppression.
      tick = world.tick;
      remember(world, standing);
      // A corrected replay may finish before its previous high-water tick.
      // Finished worlds stop advancing, so publish its first result now.
      const result = finish(world, local);
      return result ? [{ cue: result, cells: [] }] : [];
    }

    return advance(world, local, standing);
  };
}
