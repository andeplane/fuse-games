import {
  createArena,
  BALL_SPEED,
  COUNTDOWN,
  LIMIT,
  blockLayout,
  insideArena,
  PADDLE_MIN,
  PADDLE_MAX,
  MAX_BALLS,
  POWER_KINDS,
  SUBSTEPS,
  placeFormation,
  type ArenaState,
  type Participant,
} from "./state.js";
import { ARENA_MAPS, isMapId } from "./maps.js";
import { length, TAU } from "./math.js";
import { isAvatar } from "./avatars.js";

export const integer = (n: unknown, max: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
export const finite = (n: unknown, max: number): n is number =>
  typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= max;
export const validName = (n: unknown): n is string =>
  typeof n === "string" &&
  n.trim() === n &&
  Array.from(n).length >= 1 &&
  Array.from(n).length <= 24 &&
  !/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(n);
export const validId = (n: unknown): n is string =>
  typeof n === "string" &&
  /^[a-zA-Z0-9_-]{1,64}$/.test(n) &&
  !(n in Object.prototype);
export const matchId = (n: unknown): n is string =>
  typeof n === "string" && /^[\x21-\x7e]{1,64}$/.test(n);

export function encodeArena(s: ArenaState): unknown[] {
  return [
    s.tick,
    s.formationStep,
    s.phase,
    s.winner,
    s.bases.map((b) => [
      b.id,
      b.name,
      b.slot,
      b.bot,
      b.angle,
      b.alive,
      b.steer,
      b.launch,
      b.saves,
      b.broken,
      b.blocks.map((k) => k.alive),
      b.radius,
      b.radial,
      b.shrink,
      b.stickyUntil,
      b.thiefUntil,
      b.stunUntil,
      b.avatarId,
    ]),
    s.balls.map((b) => [
      b.id,
      b.x,
      b.y,
      b.vx,
      b.vy,
      b.owner,
      b.held,
      b.heldUntil,
      b.bomb,
      b.splits,
    ]),
    s.pickups.map((p) => [p.id, p.kind, p.x, p.y, p.expires]),
    s.mapId,
  ];
}

function validControls(b: unknown[]) {
  return !(
    !finite(b[4], TAU) ||
    b[4] < 0 ||
    typeof b[5] !== "boolean" ||
    (b[6] !== -1 && b[6] !== 0 && b[6] !== 1) ||
    typeof b[7] !== "boolean" ||
    !integer(b[8], 100000) ||
    !integer(b[9], 100000) ||
    !finite(b[11], PADDLE_MAX) ||
    b[11] < PADDLE_MIN ||
    (b[12] !== -1 && b[12] !== 0 && b[12] !== 1)
  );
}
function validEffects(b: unknown[], tick: number) {
  const shrink = b[13];
  return !(
    !Array.isArray(shrink) ||
    shrink.length > 2 ||
    !shrink.every(
      (n: unknown, i: number) =>
        integer(n, tick + 160) && n > tick && (i === 0 || n >= shrink[i - 1]),
    ) ||
    !integer(b[14], tick + 160) ||
    !integer(b[15], tick + 160) ||
    !integer(b[16], tick + 20)
  );
}
function validDefense(b: unknown[], mapId: ArenaState["mapId"]) {
  const blocks = b[10];
  if (
    !Array.isArray(blocks) ||
    blocks.length !== blockLayout(mapId).length ||
    !blocks.every((v) => typeof v === "boolean")
  )
    return false;
  return b[5] === true || (b[6] === 0 && b[12] === 0 && !blocks.some(Boolean));
}
function participant(b: unknown): Participant | undefined {
  if (
    !Array.isArray(b) ||
    b.length !== 18 ||
    !isAvatar(b[17]) ||
    !validId(b[0]) ||
    !validName(b[1]) ||
    !integer(b[2], 4) ||
    typeof b[3] !== "boolean"
  )
    return;
  return {
    id: b[0],
    name: b[1],
    slot: b[2],
    bot: b[3],
    avatarId: b[17],
  };
}
function participantsOf(
  bases: unknown[],
  { mapId, tick }: Pick<ArenaState, "mapId" | "tick">,
) {
  const participants: Participant[] = [];
  for (const b of bases) {
    const player = participant(b);
    if (
      !player ||
      !Array.isArray(b) ||
      !validControls(b) ||
      !validDefense(b, mapId) ||
      !validEffects(b, tick)
    )
      return;
    if (participants.some((p) => p.id === player.id || p.slot >= player.slot))
      return;
    participants.push(player);
  }
  return participants;
}
function validClock({ tick, formationStep, phase }: ArenaState) {
  const fullStep = tick * SUBSTEPS;
  if (phase === "over")
    return (
      formationStep <= fullStep &&
      formationStep > Math.max(0, (tick - 1) * SUBSTEPS) &&
      tick >= COUNTDOWN
    );
  if (formationStep !== fullStep) return false;
  if (phase === "countdown") return tick < COUNTDOWN;
  return tick >= COUNTDOWN && tick < COUNTDOWN + LIMIT;
}
function validResult(
  { phase, winner, tick, formationStep }: ArenaState,
  alive: ArenaState["bases"],
) {
  if (phase !== "over")
    return winner === null && (phase !== "playing" || alive.length >= 2);
  if (winner !== null) return alive.length === 1 && alive[0]!.id === winner;
  if (alive.length === 1) return false;
  return (
    alive.length === 0 ||
    (tick === COUNTDOWN + LIMIT && formationStep === tick * SUBSTEPS)
  );
}
function validBallPosition(b: unknown[], mapId: ArenaState["mapId"]) {
  const [, x, y] = b;
  return !(
    !finite(x, 1000) ||
    !finite(y, 1000) ||
    !insideArena(x, y) ||
    ARENA_MAPS[mapId].bumpers.some(
      (bumper) => length(x - bumper.x, y - bumper.y) < bumper.radius + 5.99,
    )
  );
}
function validVelocity(b: unknown[]) {
  const [, , , vx, vy, , held] = b;
  if (!finite(vx, BALL_SPEED + 0.01) || !finite(vy, BALL_SPEED + 0.01))
    return false;
  return held === null
    ? Math.abs(length(vx, vy) - BALL_SPEED) <= 0.01
    : vx === 0 && vy === 0;
}
function validOwnership(
  [, , , , , owner, held]: unknown[],
  alive: ArenaState["bases"],
) {
  if (owner !== null && !alive.some((p) => p.id === owner)) return false;
  return held === null || held === owner;
}
function restoreBalls(
  s: ArenaState,
  balls: unknown[],
  alive: ArenaState["bases"],
) {
  const { tick, mapId } = s;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (
      !Array.isArray(b) ||
      b.length !== 10 ||
      b[0] !== i ||
      !validBallPosition(b, mapId) ||
      !validVelocity(b) ||
      !validOwnership(b, alive) ||
      !integer(b[7], Math.max(COUNTDOWN + 60, tick + 60)) ||
      typeof b[8] !== "boolean" ||
      !integer(b[9], 2)
    )
      return;
    if (b[6] !== null && s.balls.slice(0, i).some((p) => p.held === b[6]))
      return;
    s.balls[i] = {
      id: i,
      x: b[1],
      y: b[2],
      vx: b[3],
      vy: b[4],
      owner: b[5],
      held: b[6],
      heldUntil: b[7],
      bomb: b[8],
      splits: b[9],
    };
  }
  return true;
}
function restorePickups(s: ArenaState, pickups: unknown[]) {
  const { tick, mapId } = s;
  for (const p of pickups) {
    if (
      !Array.isArray(p) ||
      p.length !== 5 ||
      !integer(p[0], 30) ||
      !POWER_KINDS.includes(p[1]) ||
      !finite(p[2], 1000) ||
      !finite(p[3], 1000) ||
      !insideArena(p[2], p[3], 24) ||
      ARENA_MAPS[mapId].bumpers.some(
        (bumper) =>
          length(p[2] - bumper.x, p[3] - bumper.y) < bumper.radius + 23.99,
      ) ||
      !integer(p[4], tick + 400) ||
      p[4] <= tick ||
      s.pickups.some((k) => k.id >= p[0])
    )
      return;
    s.pickups.push({ id: p[0], kind: p[1], x: p[2], y: p[3], expires: p[4] });
  }
  return true;
}
function validLists(bases: unknown, balls: unknown, pickups: unknown) {
  return !(
    !Array.isArray(bases) ||
    bases.length < 2 ||
    bases.length > 5 ||
    !Array.isArray(balls) ||
    balls.length < bases.length ||
    balls.length > MAX_BALLS ||
    !Array.isArray(pickups) ||
    pickups.length > 3
  );
}
/** Fixed-size arrays and derived geometry keep arbitrary checkpoint objects out of the engine. */
export function decodeArena(raw: unknown): ArenaState | undefined {
  if (!Array.isArray(raw) || raw.length !== 8) return;
  const [tick, formationStep, phase, winner, bases, balls, pickups, mapId] =
    raw;
  if (
    !integer(tick, COUNTDOWN + LIMIT) ||
    !isMapId(mapId) ||
    !integer(formationStep, (COUNTDOWN + LIMIT) * SUBSTEPS) ||
    !["countdown", "playing", "over"].includes(phase) ||
    !validLists(bases, balls, pickups)
  )
    return;
  const participants = participantsOf(bases, { mapId, tick });
  if (!participants) return;
  const s = createArena(participants, mapId);
  s.tick = tick;
  s.formationStep = formationStep;
  s.phase = phase;
  placeFormation(s);
  if (winner !== null && !participants.some((p) => p.id === winner)) return;
  s.winner = winner;
  s.bases.forEach((b, i) => {
    const v = bases[i];
    b.angle = v[4];
    b.alive = v[5];
    b.steer = v[6];
    b.launch = v[7];
    b.saves = v[8];
    b.broken = v[9];
    b.radius = v[11];
    b.radial = v[12];
    b.shrink = [...v[13]];
    b.stickyUntil = v[14];
    b.thiefUntil = v[15];
    b.stunUntil = v[16];
    b.blocks.forEach((k, j) => (k.alive = v[10][j]));
  });
  const alive = s.bases.filter((b) => b.alive);
  if (!validClock(s) || !validResult(s, alive)) return;
  if (!restoreBalls(s, balls, alive) || !restorePickups(s, pickups)) return;
  return s;
}
