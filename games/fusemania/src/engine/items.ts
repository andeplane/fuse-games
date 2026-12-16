import { hash, SALT } from "./chance.js";
import { type Player, type Effect, type PlayContext } from "./player.js";
import {
  ITEM_KINDS,
  ITEM_BASE,
  ITEM_GAP_FLOOR,
  ITEM_GAP_FULL_PCT,
  ITEM_POWER,
  ITEM_TILT,
  ITEM_SCALABLE,
  MAX_EFFECTS,
  MINES,
  MINE_SHARE,
  NO_ITEM,
  isAttack,
  ITEM_EVERY_MS,
  ITEM_FIRST_MS,
} from "./rules.js";
import { TAP, MINE, type Steps, type StepNote } from "./steps.js";

// Effect intensity, relative score gaps and tilt all use thousandths.
export const FULL_STRENGTH = 1000;
const GAP_SCALE = FULL_STRENGTH * 100; // The denominator is a percentage.
const LEADER_GAP_PCT = 5;
const LEADER_BOOST_EVERY = 4;
const BASE_INTENSITY = 600;
const GAP_REDUCTION = 400;
const itemCache = new WeakMap<Steps, ReadonlySet<number>>();
/** The notes of a chart that carry a power-up in a battle: the first note at or after each item time. */
export function itemNotes(steps: Steps): ReadonlySet<number> {
  let set = itemCache.get(steps);
  if (!set) {
    const made = new Set<number>();
    let due = steps.firstMs + ITEM_FIRST_MS;
    for (const [id, note] of steps.notes.entries()) {
      if (note.kind === MINE || note.ms < due) continue;
      made.add(id);
      while (due <= note.ms) due += ITEM_EVERY_MS;
    }
    itemCache.set(steps, (set = made));
  }
  return set;
}

/** Stored thousandths; old fixture effects represent full strength. */
export const effectIntensity = (effect: Effect): number =>
  ITEM_SCALABLE[effect[0]] ? (effect[4] ?? FULL_STRENGTH) : FULL_STRENGTH;

/** Snapshot target-relative pressure. Ties are mild; a clear leader occasionally gets full strength. */
export function attackIntensity(
  ratings: readonly number[],
  slot: number,
  roll: number,
): number {
  const top = Math.max(ITEM_GAP_FLOOR, ...ratings);
  const own = ratings[slot] ?? 0;
  const gap = Math.min(
    FULL_STRENGTH,
    Math.max(
      0,
      Math.trunc(
        ((Math.max(...ratings) - own) * GAP_SCALE) / (top * ITEM_GAP_FULL_PCT),
      ),
    ),
  );
  const rival = Math.max(0, ...ratings.filter((_, other) => other !== slot));
  if (
    own > rival &&
    (own - rival) * 100 >= top * LEADER_GAP_PCT &&
    roll % LEADER_BOOST_EVERY === 0
  )
    return FULL_STRENGTH;
  return BASE_INTENSITY - Math.trunc((gap * GAP_REDUCTION) / FULL_STRENGTH);
}

/** Whether an effect of `kind` covers a note at `ms`. */
export const under = (
  effects: readonly Effect[],
  kind: number,
  ms: number,
): boolean =>
  effects.some(
    (effect) => effect[0] === kind && effect[1] <= ms && ms < effect[2],
  );

/** Whether a mine attack has turned this tap into a mine. Holds, rolls and item notes are never turned. */
export function turnedMine(
  effects: readonly Effect[],
  seed: number,
  id: number,
  note: StepNote,
  items?: ReadonlySet<number>,
): boolean {
  return (
    note.kind === TAP &&
    !items?.has(id) &&
    effects.some(
      (effect) =>
        effect[0] === MINES &&
        effect[1] <= note.ms &&
        note.ms < effect[2] &&
        (hash(seed, id, SALT.convertTap) % 100) * FULL_STRENGTH <
          MINE_SHARE * effectIntensity(effect),
    )
  );
}

/** Adds an effect; one of the same kind it touches or overlaps is stretched instead. */
export function addEffect(
  player: Player,
  kind: number,
  from: number,
  until: number,
  by: number,
  intensity = FULL_STRENGTH,
): void {
  for (const effect of player.effects)
    if (
      effect[0] === kind &&
      effectIntensity(effect) === intensity &&
      effect[1] <= until &&
      from <= effect[2]
    ) {
      effect[1] = Math.min(effect[1], from);
      effect[2] = Math.max(effect[2], until);
      effect[3] = by;
      return;
    }
  if (player.effects.length < MAX_EFFECTS)
    player.effects.push(
      intensity === FULL_STRENGTH
        ? [kind, from, until, by]
        : [kind, from, until, by, intensity],
    );
}

/**
 * Where a rider stands for the drop table, from -1000 (a full gap ahead of the others) to 1000 (a full gap behind):
 * its rating against the average of the others', as a share of the best rating in the match. Level riders, and a
 * rider alone, are at 0. Whole numbers only, so every device gets the same answer.
 */
export function itemEdge(ratings: readonly number[], slot: number): number {
  if (ratings.length < 2) return 0;
  let sum = 0,
    top = ITEM_GAP_FLOOR;
  for (let other = 0; other < ratings.length; other++) {
    if (other !== slot) sum += ratings[other]!;
    if (ratings[other]! > top) top = ratings[other]!;
  }
  const behind = Math.trunc(sum / (ratings.length - 1)) - ratings[slot]!;
  const edge = Math.trunc((behind * GAP_SCALE) / (top * ITEM_GAP_FULL_PCT));
  return Math.max(-FULL_STRENGTH, Math.min(FULL_STRENGTH, edge));
}

/**
 * The drop table for a rider at `edge` (see `itemEdge`): each item's base weight, scaled up or down by how its power
 * sits against the middle of the scale, in proportion to the edge. A rider alone gets only the items used on itself.
 */
export function itemWeights(edge: number, alone: boolean): number[] {
  const weights: number[] = [];
  for (let kind = 0; kind < ITEM_KINDS; kind++) {
    // Power 1..10 is -9..9 around the middle; a full edge moves a weight by up to ITEM_TILT thousandths.
    const tilt = Math.trunc(
      (edge * (2 * ITEM_POWER[kind]! - 11) * ITEM_TILT) / 9000,
    );
    weights.push(
      alone && isAttack(kind)
        ? 0
        : ITEM_BASE[kind]! * Math.max(0, FULL_STRENGTH + tilt),
    );
  }
  return weights;
}

/** The item a note gives: likelier strong the further behind the rider is; a rider alone gets only its own kind. */
export function rollItem(ctx: PlayContext, id: number): number {
  const weights = itemWeights(ctx.edge, ctx.of <= 1);
  let total = 0;
  for (const weight of weights) total += weight;
  let pick = hash(ctx.seed, id, SALT.item + ctx.slot) % total;
  for (let kind = 0; kind < ITEM_KINDS; kind++) {
    if (pick < weights[kind]!) return kind;
    pick -= weights[kind]!;
  }
  return NO_ITEM;
}
