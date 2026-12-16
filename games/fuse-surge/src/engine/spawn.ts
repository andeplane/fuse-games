import { div, xorshift } from "./math.js";
import {
  EVERY_LANE,
  HIGH,
  LOW,
  TALL,
  curveAt,
  gapAt,
  sendsTall,
  type Kind,
  type World,
} from "./world.js";

import * as T from "./tuning.js";
/** A chance in a hundred that starts when the curve reaches `from` and grows to `most`. */
const chance = (
  curve: number,
  { from, most }: { from: number; most: number },
): number => {
  if (curve < from) return 0;
  const grown = 8 + div(curve - from, T.CHANCE_STEP);
  return grown > most ? most : grown;
};

function draw(world: World) {
  world.rng = xorshift(world.rng);
  return world.rng;
}
function send(
  world: World,
  { kind, flip, lane }: { kind: Kind; flip: boolean; lane: number },
) {
  world.surges.push({
    id: world.nextId,
    kind,
    flip,
    lane,
    x: T.SPAWN_X,
    done: 0,
    hit: 0,
  });
  world.nextId = world.nextId >= 0x7fff_ffff ? 1 : world.nextId + 1;
}
function volley(world: World) {
  // The Warden's volley: a bolt down some of the lanes that still have a rider, low or high each on its own.
  let sent = 0;
  const standing: number[] = [];
  for (const [slot, rider] of world.riders.entries()) {
    if (rider.out) continue;
    standing.push(slot);
    const roll = draw(world);
    if (roll % 100 >= T.BOLT_CHANCE) continue;
    send(world, {
      kind: (roll >>> 8) & 1 ? HIGH : LOW,
      flip: false,
      lane: slot,
    });
    sent++;
  }
  if (!sent && standing.length) {
    const roll = draw(world);
    send(world, {
      kind: (roll >>> 8) & 1 ? HIGH : LOW,
      flip: false,
      lane: standing[(roll >>> 9) % standing.length]!,
    });
  }
}
function ordinary(world: World, curve: number) {
  let kind: Kind = draw(world) & 1 ? HIGH : LOW;
  if (world.run >= T.MAX_RUN && kind === world.runKind)
    kind = kind === LOW ? HIGH : LOW;
  world.run = kind === world.runKind ? world.run + 1 : 1;
  world.runKind = kind;
  const flip =
    draw(world) % 100 <
    chance(curve, { from: T.FLIP_FROM, most: T.FLIP_CHANCE_MAX });
  const pair =
    draw(world) % 100 <
    chance(curve, { from: T.PAIR_FROM, most: T.PAIR_CHANCE_MAX });
  // A flipping surge shows the other height until the gate; `kind` is what it strikes as.
  send(world, {
    kind: flip ? (kind === LOW ? HIGH : LOW) : kind,
    flip,
    lane: EVERY_LANE,
  });
  return pair;
}

export function spawn(world: World): void {
  if (world.nextSpawn > 0) {
    world.nextSpawn--;
    return;
  }
  const { rules } = world,
    { pace } = rules;
  const curve = curveAt(world.clock, rules);
  /** The least clear deck after this spawn, and whether the next one follows as a tight pair. */
  let rest = 0,
    pair = false;
  if (world.tallNext) {
    // Decided at the spawn before, which left the deck clear ahead of it.
    world.tallNext = false;
    world.run = 0;
    send(world, { kind: TALL, flip: false, lane: EVERY_LANE });
    rest = T.TALL_REST;
  } else if (
    rules.boss &&
    draw(world) % 100 <
      chance(curve, { from: T.BOSS_FROM, most: T.BOSS_CHANCE_MAX })
  ) {
    volley(world);
  } else pair = ordinary(world, curve);
  // A tall surge is chosen one spawn early and never as the second of a pair: the deck is clear before it.
  if (
    sendsTall(rules) &&
    !pair &&
    draw(world) % 100 <
      chance(curve, { from: T.TALL_FROM, most: T.TALL_CHANCE_MAX })
  ) {
    world.tallNext = true;
    rest = T.TALL_REST;
  }
  // A pair comes as close as surges ever do; otherwise the gap is jittered a quarter either way, down to its floor.
  const gap = div(gapAt(world.clock, rules) * (192 + (draw(world) % 129)), 256);
  const next = pair
    ? T.PAIR_GAP[pace]
    : gap < T.GAP_MIN[pace]
      ? T.GAP_MIN[pace]
      : gap;
  world.nextSpawn = next < rest ? rest : next;
}
