import { LAPS } from "./room.js";
import { type TruckStats } from "./sim/config.js";
import { createTruck, type Truck } from "./sim/truck.js";
import { getOffroadCourse } from "./offroad/course.js";
import { isOffroadCpuState, type OffroadCpuState } from "./offroad/cpu.js";
import type { OffroadMotion, OffroadUpgradeLevel } from "./offroad/motion.js";
import type { OffroadSuspension } from "./offroad/suspension.js";
import { word, count, isTuple, MAX_COUNTER } from "./checkpoint-fields.js";

const MAX_COORD = 100_000;
const MAX_SPEED = 100_000;
const MAX_ANGLE = 1_000;
export const encodeTruck = (t: Truck): unknown[] => [
  t.slot,
  [t.x, t.y, t.heading, t.speed],
  [
    t.stats.topSpeed,
    t.stats.accelTime,
    t.stats.turnRateHigh,
    t.stats.landingMul,
    t.stats.maxArmor,
    t.stats.nitros,
    t.stats.mass,
  ],
  [
    t.motion.x,
    t.motion.y,
    t.motion.heading,
    t.motion.momentum,
    t.motion.speed,
    t.motion.throttle,
    t.motion.nitros,
    t.motion.nitroTicks,
    t.motion.backwards,
    t.motion.acceleration,
    t.motion.vx,
    t.motion.vy,
  ],
  [
    t.suspension.bodyHeight,
    t.suspension.groundHeight,
    ...t.suspension.wheels.map((w) => [w.height, w.velocity, w.clearance]),
  ],
  t.contactMask,
  t.cash,
  t.cpu
    ? [
        t.cpu.current,
        t.cpu.next,
        t.cpu.pc,
        t.cpu.radius,
        t.cpu.pedal,
        t.cpu.level,
      ]
    : null,
  [t.turnDir, t.prevNitro],
  [t.nitroUntilTick, t.airborneUntilTick, t.wallTicks],
  [
    t.laps,
    t.checkpoint,
    t.progress,
    t.wrongWayTicks,
    t.finishedTick,
    t.lapsLed,
    t.nitrosUsed,
  ],
  t.dosProgress,
  t.cpuBase ?? null,
  t.upgrades
    ? [t.upgrades.topSpeed, t.upgrades.tires, t.upgrades.shocks]
    : null,
];

/** A number every peer hashes the same way: finite, never `-0`, and inside a sane range. */
const real = (value: unknown, limit = MAX_COORD): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  !Object.is(value, -0) &&
  Math.abs(value) <= limit;
const grade = (v: unknown): v is OffroadUpgradeLevel => count(v, 5);
const signedWord = (v: unknown): v is number =>
  typeof v === "number" &&
  Number.isInteger(v) &&
  !Object.is(v, -0) &&
  v >= -32768 &&
  v <= 32767;

function decodeMotion(raw: unknown): OffroadMotion | undefined {
  if (!isTuple(raw, 12)) return;
  const [
    x,
    y,
    heading,
    momentum,
    speed,
    throttle,
    nitros,
    nitroTicks,
    backwards,
    acceleration,
    vx,
    vy,
  ] = raw;
  if (
    // The DOS movement words wrap at the left edge. Even a committed position
    // can lie outside the terrain grid (observed on the second course).
    !word(x) ||
    !word(y) ||
    !word(heading) ||
    !word(momentum) ||
    !word(speed) ||
    !count(throttle, 256) ||
    !count(nitros, 99) ||
    !count(nitroTicks, 20) ||
    typeof backwards !== "boolean" ||
    !word(acceleration) ||
    !signedWord(vx) ||
    !signedWord(vy)
  )
    return;
  return {
    x,
    y,
    heading,
    momentum,
    speed,
    throttle,
    nitros,
    nitroTicks,
    backwards,
    acceleration,
    vx,
    vy,
  };
}

function decodeWheel(
  raw: unknown,
): OffroadSuspension["wheels"][number] | undefined {
  if (!isTuple(raw, 3)) return;
  const [height, velocity, clearance] = raw;
  if (!word(height) || !signedWord(velocity) || !word(clearance)) return;
  return { height, velocity, clearance };
}

function decodeSuspension(raw: unknown): OffroadSuspension | undefined {
  if (!isTuple(raw, 6)) return;
  const [bodyHeight, groundHeight] = raw;
  const [a, b, c, d] = raw.slice(2).map(decodeWheel);
  if (!word(bodyHeight) || !word(groundHeight) || !a || !b || !c || !d) return;
  return { bodyHeight, groundHeight, wheels: [a, b, c, d] };
}
const turn = (value: unknown): value is -1 | 0 | 1 =>
  value === -1 || value === 1 || (value === 0 && !Object.is(value, -0));

const positiveReal = (value: unknown, limit: number): value is number =>
  real(value, limit) && value > 0;

function decodeStats(raw: unknown): TruckStats | undefined {
  if (!isTuple(raw, 7)) return;
  const [
    topSpeed,
    accelTime,
    turnRateHigh,
    landingMul,
    maxArmor,
    nitros,
    mass,
  ] = raw;
  if (
    !positiveReal(topSpeed, MAX_SPEED) ||
    !positiveReal(accelTime, MAX_COUNTER) ||
    !positiveReal(turnRateHigh, MAX_ANGLE) ||
    !positiveReal(landingMul, MAX_COUNTER) ||
    !count(maxArmor) ||
    maxArmor === 0 ||
    !count(nitros, 99) ||
    !positiveReal(mass, MAX_COUNTER)
  )
    return;
  return {
    topSpeed,
    accelTime,
    turnRateHigh,
    landingMul,
    maxArmor,
    nitros,
    mass,
  };
}

function decodeCpu(
  raw: unknown,
  trackName: string,
): OffroadCpuState | undefined {
  if (!isTuple(raw, 6)) return;
  const [current, next, pc, radius, pedal, level] = raw;
  const cpu = { current, next, pc, radius, pedal, level };
  return isOffroadCpuState(cpu, trackName) ? cpu : undefined;
}

function decodeDriverSetup(
  rawCpu: unknown,
  cpuBase: unknown,
  rawUpgrades: unknown,
  trackName: string,
  bot: boolean | undefined,
): Pick<Truck, "cpu" | "cpuBase" | "upgrades"> | undefined {
  if (rawCpu !== null) {
    const cpu = decodeCpu(rawCpu, trackName);
    if (bot === false || !cpu || !count(cpuBase, 17) || rawUpgrades !== null)
      return;
    return { cpu, cpuBase };
  }
  if (bot === true || cpuBase !== null || !isTuple(rawUpgrades, 3)) return;
  const [topSpeed, tires, shocks] = rawUpgrades;
  if (!grade(topSpeed) || !grade(tires) || !grade(shocks)) return;
  return { upgrades: { topSpeed, tires, shocks } };
}

function decodePose(raw: unknown) {
  if (!isTuple(raw, 4)) return;
  const [x, y, heading, speed] = raw;
  if (
    !real(x) ||
    !real(y) ||
    !real(heading, MAX_ANGLE) ||
    !real(speed, MAX_SPEED)
  )
    return;
  return { x, y, heading, speed };
}

function decodeSteering(raw: unknown) {
  if (!isTuple(raw, 2)) return;
  const [turnDir, prevNitro] = raw;
  if (!turn(turnDir) || typeof prevNitro !== "boolean") return;
  return { turnDir, prevNitro };
}

function decodeEffects(raw: unknown, tick: number) {
  if (!isTuple(raw, 3)) return;
  const [nitroUntilTick, airborneUntilTick, wallTicks] = raw;
  if (
    !count(nitroUntilTick, tick + 20) ||
    !count(airborneUntilTick, tick + 1) ||
    !count(wallTicks, tick)
  )
    return;
  return { nitroUntilTick, airborneUntilTick, wallTicks };
}

function decodeProgress(raw: unknown, tick: number, trackName: string) {
  if (!isTuple(raw, 7)) return;
  const [
    laps,
    checkpoint,
    progress,
    wrongWayTicks,
    finishedTick,
    lapsLed,
    nitrosUsed,
  ] = raw;
  if (
    !count(laps, LAPS) ||
    !count(checkpoint, getOffroadCourse(trackName).regions.length - 1) ||
    !real(progress) ||
    !count(wrongWayTicks, tick) ||
    !count(finishedTick, tick) ||
    !count(lapsLed, laps) ||
    (finishedTick !== 0) !== (laps === LAPS) ||
    !count(nitrosUsed)
  )
    return;
  return {
    laps,
    checkpoint,
    progress,
    wrongWayTicks,
    finishedTick,
    lapsLed,
    nitrosUsed,
  };
}

export function decodeTruck(
  raw: unknown,
  {
    slot,
    slots,
    tick,
    trackName,
    bot,
  }: {
    slot: number;
    slots: number;
    tick: number;
    trackName: string;
    bot: boolean | undefined;
  },
): Truck | undefined {
  if (!isTuple(raw, 14)) return;
  const [
    itsSlot,
    rawPose,
    rawStats,
    rawMotion,
    rawSuspension,
    contactMask,
    cash,
    rawCpu,
    rawSteering,
    rawEffects,
    rawProgress,
    dosProgress,
    cpuBase,
    rawUpgrades,
  ] = raw;
  if (itsSlot !== slot) return;
  const pose = decodePose(rawPose);
  const steering = decodeSteering(rawSteering);
  const effects = decodeEffects(rawEffects, tick);
  const progress = decodeProgress(rawProgress, tick, trackName);
  if (!pose || !steering || !effects || !progress) return;
  const stats = decodeStats(rawStats),
    motion = decodeMotion(rawMotion),
    suspension = decodeSuspension(rawSuspension);
  const setup = decodeDriverSetup(rawCpu, cpuBase, rawUpgrades, trackName, bot);
  if (
    !stats ||
    !motion ||
    !suspension ||
    !setup ||
    !count(contactMask, (1 << slots) - 1) ||
    (contactMask & (1 << slot)) !== 0 ||
    !count(cash, 99) ||
    !word(dosProgress)
  )
    return;
  return {
    ...createTruck(
      slot,
      pose.x,
      pose.y,
      pose.heading,
      stats,
      motion,
      suspension,
    ),
    speed: pose.speed,
    nitros: motion.nitros,
    cash,
    dosProgress,
    ...setup,
    contactMask,
    ...steering,
    ...effects,
    ...progress,
  };
}
