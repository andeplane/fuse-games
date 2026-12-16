import * as T from "./tuning.js";
import {
  EVERY_LANE,
  PHASES,
  REASONS,
  TALL,
  isHits,
  isPace,
  isPlayerCount,
  isSeconds,
  isTarget,
  limitOf,
  sendsTall,
  type Kind,
  type Rider,
  type Rules,
  type Surge,
  type World,
} from "./world.js";

/**
 * The world as checkpoint fields: flat tuples of integers (and the rider ids) that MessagePack carries, and a
 * decoder that checks every one against the bounds and the consistency the simulation keeps. `decodeWorld` returns
 * a whole new world or nothing; it never changes what it was given and never returns a half-checked one.
 */
const VERSION = 2;
const RIDER_FIELDS = 16,
  SURGE_FIELDS = 7,
  RULE_FIELDS = 9,
  /** The world's own fields; one more for each rider after them. */
  HEAD_FIELDS = 19;
/** Steps to the next surge never exceed the widest gap with its jitter. */
const MOST_GAP = 256;

const int = (value: unknown, low: number, high: number): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  !Object.is(value, -0) &&
  value >= low &&
  value <= high;
const flag = (value: unknown): value is 0 | 1 => value === 0 || value === 1;
const tuple = (value: unknown, length: number): value is unknown[] =>
  Array.isArray(value) && value.length === length;
const uint32 = (value: unknown): value is number => int(value, 1, 0xffff_ffff);
/** A rider's id: the member or bot id the room seats, as an opaque short string. */
export const riderId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 64;

const encodeRider = (r: Rider): unknown[] => [
  r.id,
  r.x,
  r.y,
  r.vy,
  r.duck ? 1 : 0,
  r.jumpHeld ? 1 : 0,
  r.buffer,
  r.jumps,
  r.hits,
  r.out ? 1 : 0,
  r.reel,
  r.grace,
  r.streak,
  r.wins,
  r.dodges,
  r.taken,
];
const encodeSurge = (s: Surge): unknown[] => [
  s.id,
  s.kind,
  s.flip ? 1 : 0,
  s.lane,
  s.x,
  s.done,
  s.hit,
];

export function encodeWorld(world: World): unknown[] {
  const { rules } = world;
  return [
    VERSION,
    world.seed,
    world.step,
    PHASES.indexOf(world.phase),
    world.phaseSteps,
    world.round,
    world.clock,
    [
      rules.hits,
      rules.seconds,
      rules.pace,
      rules.target,
      rules.recover ? 1 : 0,
      rules.double ? 1 : 0,
      rules.tall ? 1 : 0,
      rules.boss ? 1 : 0,
      rules.glide ? 1 : 0,
    ],
    world.rng,
    world.nextSpawn,
    world.nextId,
    world.runKind,
    world.run,
    world.tallNext ? 1 : 0,
    world.lastWinners,
    REASONS.indexOf(world.lastReason),
    world.winners,
    world.hitCounter,
    world.surges.map(encodeSurge),
    ...world.riders.map(encodeRider),
  ];
}

function decodeRules(raw: unknown): Rules | undefined {
  if (!tuple(raw, RULE_FIELDS)) return;
  const [hits, seconds, pace, target, recover, double, tall, boss, glide] = raw;
  if (
    !isHits(hits) ||
    !isSeconds(seconds) ||
    !isPace(pace) ||
    !isTarget(target) ||
    !flag(recover) ||
    !flag(double) ||
    !flag(tall) ||
    !flag(boss) ||
    !flag(glide)
  )
    return;
  return {
    hits,
    seconds,
    pace,
    target,
    recover: recover === 1,
    double: double === 1,
    tall: tall === 1,
    boss: boss === 1,
    glide: glide === 1,
  };
}

function decodeMotion(raw: unknown[]) {
  const [x, y, vy, duck, jumpHeld, buffer, jumps] = raw;
  if (
    !int(x, T.OUT_X, T.START_X) ||
    !int(y, -T.FALL_DEPTH, T.MAX_Y) ||
    !int(vy, -T.MAX_FALL_V, T.JUMP_V) ||
    !flag(duck) ||
    !flag(jumpHeld) ||
    !int(buffer, 0, T.JUMP_BUFFER) ||
    !flag(jumps)
  )
    return;
  return {
    x,
    y,
    vy,
    duck: duck === 1,
    jumpHeld: jumpHeld === 1,
    buffer,
    jumps,
  };
}

function validMotion(rider: Rider, rules: Rules): boolean {
  const { x, y, vy, duck, jumps } = rider;
  const grounded = y === 0 && vy === 0;
  if (y < 0 && x >= T.EDGE_X) return false;
  if (duck && !grounded) return false;
  // An air jump is spent only in the air, and only where the rule allows one.
  return jumps === 0 || (rules.double && !grounded);
}

function validKnockout(rider: Rider, rules: Rules): boolean {
  const { out, hits, x, y, duck, reel, grace } = rider;
  // A rider is out exactly when it has taken the round's hits; only then is it past the edge or below the deck,
  // and it is done ducking and reeling.
  if (out !== hits >= rules.hits) return false;
  if (!out && (x < T.LAST_X || y < 0)) return false;
  if (out && (duck || reel > 0 || grace > 0)) return false;
  return !(reel > 0 && grace > 0);
}

function decodeRiderStats(raw: unknown[], rules: Rules) {
  const [hits, out, reel, grace, streak, wins, dodges, taken] = raw;
  if (
    !int(hits, 0, rules.hits) ||
    !flag(out) ||
    !int(reel, 0, T.REEL_STEPS) ||
    !int(grace, 0, T.GRACE_STEPS) ||
    !int(streak, 0, T.STREAK_FOR_STEP) ||
    !int(wins, 0, rules.target) ||
    !int(dodges, 0, T.MOST_DODGES) ||
    !int(taken, 0, T.MOST_TAKEN)
  )
    return;
  return {
    hits,
    out: out === 1,
    reel,
    grace,
    streak,
    wins,
    dodges,
    taken,
  };
}

function decodeRider(raw: unknown, rules: Rules): Rider | undefined {
  if (!tuple(raw, RIDER_FIELDS)) return;
  const id = raw[0];
  const motion = decodeMotion(raw.slice(1, 8));
  const stats = decodeRiderStats(raw.slice(8), rules);
  if (!riderId(id) || !motion || !stats) return;
  const rider: Rider = { id, ...motion, ...stats };
  return validMotion(rider, rules) && validKnockout(rider, rules)
    ? rider
    : undefined;
}

function validSurgeKind({ kind, lane, flip, x }: Surge, rules: Rules): boolean {
  // A surge flips at the gate, so none past it still has a flip to make.
  if (flip && x <= T.GATE_X) return false;
  // A tall surge spans the deck, never flips, and comes only where it can be cleared; bolts are the Warden's.
  if (kind === TALL) return lane === EVERY_LANE && !flip && sendsTall(rules);
  return lane === EVERY_LANE || (!flip && rules.boss);
}

function decodeMasks(done: unknown, hit: unknown, masks: number) {
  if (
    !int(done, 0, masks) ||
    !int(hit, 0, masks) ||
    (done & ~masks) !== 0 ||
    (hit & ~done) !== 0
  )
    return;
  return { done, hit };
}

function decodeSurge(
  raw: unknown,
  riders: number,
  rules: Rules,
): Surge | undefined {
  if (!tuple(raw, SURGE_FIELDS)) return;
  const [id, kind, flip, lane, x, done, hit] = raw;
  if (!int(lane, EVERY_LANE, riders - 1)) return;
  // A surge across the deck is settled rider by rider; a bolt only with the rider whose lane it runs down.
  const masks = lane === EVERY_LANE ? (1 << riders) - 1 : 1 << lane;
  const settled = decodeMasks(done, hit, masks);
  if (
    !int(id, 1, 0x7fff_ffff) ||
    !int(kind, 0, TALL) ||
    !flag(flip) ||
    !int(x, T.EXIT_X + 1, T.SPAWN_X) ||
    !settled
  )
    return;
  const surge = {
    id,
    kind: kind as Kind,
    flip: flip === 1,
    lane,
    x,
    ...settled,
  };
  return validSurgeKind(surge, rules) ? surge : undefined;
}

function decodeSurges(
  raw: unknown,
  riders: number,
  rules: Rules,
): Surge[] | undefined {
  if (!Array.isArray(raw) || raw.length > T.MAX_SURGES) return;
  const surges: Surge[] = [];
  for (const item of raw) {
    const surge = decodeSurge(item, riders, rules);
    if (!surge) return;
    // In the order they were sent out: each one is behind the one before it, except a volley's bolts, which run
    // abreast in lane order.
    const last = surges[surges.length - 1];
    if (
      last &&
      (last.x > surge.x ||
        (last.x === surge.x &&
          (last.lane === EVERY_LANE || surge.lane <= last.lane)))
    )
      return;
    if (surges.some((known) => known.id === surge.id)) return;
    surges.push(surge);
  }
  return surges;
}

function decodeSpawner(raw: unknown[], rules: Rules) {
  const [rng, nextSpawn, nextId, runKind, run, tallNext] = raw;
  if (
    !uint32(rng) ||
    !int(nextSpawn, 0, MOST_GAP) ||
    !int(nextId, 1, 0x7fff_ffff) ||
    !flag(runKind) ||
    !int(run, 0, T.MAX_RUN) ||
    !flag(tallNext) ||
    (tallNext === 1 && !sendsTall(rules))
  )
    return;
  return { rng, nextSpawn, nextId, runKind, run, tallNext: tallNext === 1 };
}

function decodeResults(raw: unknown[], count: number) {
  const [lastWinners, reasonIndex, winners, hitCounter] = raw;
  const masks = (1 << count) - 1;
  if (
    !int(lastWinners, 0, masks) ||
    !int(reasonIndex, 0, REASONS.length - 1) ||
    !int(winners, 0, masks) ||
    !int(hitCounter, 0, T.COUNTER - 1)
  )
    return;
  return {
    lastWinners,
    lastReason: REASONS[reasonIndex]!,
    winners,
    hitCounter,
  };
}

function decodeRound(raw: unknown[], rules: Rules) {
  const [phaseIndex, phaseSteps, round, clock] = raw;
  if (
    !int(phaseIndex, 0, PHASES.length - 1) ||
    !int(round, 1, T.MAX_ROUNDS) ||
    !int(clock, 0, limitOf(rules))
  )
    return;
  const phase = PHASES[phaseIndex]!;
  const timed = phase === "ready" || phase === "break";
  if (
    !int(
      phaseSteps,
      timed ? 1 : 0,
      phase === "ready" ? T.READY_STEPS : phase === "break" ? T.BREAK_STEPS : 0,
    )
  )
    return;
  return { phase, phaseSteps, round, clock };
}

function decodeRiders(raw: unknown[], rules: Rules) {
  const riders: Rider[] = [];
  for (const item of raw) {
    const rider = decodeRider(item, rules);
    if (!rider || riders.some((known) => known.id === rider.id)) return;
    riders.push(rider);
  }
  return riders;
}

function consistentRound(world: World): boolean {
  const { riders, surges, phase, clock, rules, tallNext } = world;
  const standing = riders.filter((rider) => !rider.out).length;
  // A countdown has played nothing yet; a round being played still has two riders and time on its clock.
  if (phase === "ready")
    return (
      clock === 0 && !surges.length && standing === riders.length && !tallNext
    );
  if (phase === "play") return standing >= 2 && clock < limitOf(rules);
  return true;
}

function consistentResults(world: World): boolean {
  const { riders, phase, winners, rules, lastReason, lastWinners, round } =
    world;
  const best = Math.max(...riders.map((rider) => rider.wins));
  const settled = phase === "break" || phase === "over";
  let leaders = 0;
  for (const [slot, rider] of riders.entries())
    if (rider.wins === best) leaders |= 1 << slot;
  // Every round that ended named a reason and at least one winner.
  if ((lastReason === "none") !== (lastWinners === 0)) return false;
  if ((lastReason === "none") !== (round === 1 && !settled)) return false;
  // Only the round that just ended can have reached the target; a finished match names exactly its leaders.
  if (!settled && best >= rules.target) return false;
  return phase === "over"
    ? best >= rules.target && winners === leaders && winners !== 0
    : winners === 0;
}

function decodeHeader(fields: unknown[]) {
  const [version, seed, step] = fields;
  const rules = decodeRules(fields[7]);
  if (
    version !== VERSION ||
    !rules ||
    !uint32(seed) ||
    !int(step, 0, 0xffff_ffff)
  )
    return;
  const round = decodeRound(fields.slice(3, 7), rules);
  if (!round) return;
  return { seed, step, ...round, rules };
}

export function decodeWorld(raw: unknown): World | undefined {
  if (!Array.isArray(raw)) return;
  const count = raw.length - HEAD_FIELDS;
  if (!isPlayerCount(count)) return;
  const fields = raw as unknown[];
  const header = decodeHeader(fields);
  if (!header) return;
  const { rules } = header;
  const spawner = decodeSpawner(fields.slice(8, 14), rules);
  const results = decodeResults(fields.slice(14, 18), count);
  if (!spawner || !results) return;
  const surges = decodeSurges(fields[HEAD_FIELDS - 1], count, rules);
  const riders = decodeRiders(fields.slice(HEAD_FIELDS), rules);
  if (!surges || !riders) return;
  const world: World = {
    ...header,
    ...spawner,
    riders,
    surges,
    ...results,
  };
  return consistentRound(world) && consistentResults(world) ? world : undefined;
}
