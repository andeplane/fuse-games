import { isMapId } from "./maps.js";
import type { Input, Tuning } from "./world.js";
import { ZONE_KEYS } from "./zones.js";
import { ALL_POWERS } from "./power-rules.js";

import { integer, plain } from "./snapshot-values.js";

export const TUNING_BOUNDS = {
  speed: [180, 600],
  jump: [400, 1000],
  gravity: [800, 2600],
  air: [10, 100],
  pull: [300, 1800],
  range: [250, 1000],
} as const;
const onOff = (v: unknown): v is "on" | "off" => v === "on" || v === "off";
function isExperiment(value: unknown): value is Tuning["experiment"] {
  return (
    value === "movement" ||
    value === "target" ||
    value === "ball" ||
    value === "ricochet" ||
    value === "surge"
  );
}
type GameOptions = Pick<
  Tuning,
  "map" | "botLevel" | "bomb" | "powerUps" | "jumpMode" | "wire" | "rules"
>;
function botLevel(v: unknown): v is Tuning["botLevel"] {
  return v === "easy" || v === "normal" || v === "hard";
}
function bombMode(v: unknown): v is Tuning["bomb"] {
  return v === "off" || v === "fuse" || v === "impact";
}
function hasGameOptions(
  raw: unknown,
): raw is Record<string, unknown> & GameOptions {
  if (
    !plain(raw) ||
    Object.keys(raw).length !== 14 + ZONE_KEYS.length ||
    !isMapId(raw.map) ||
    ZONE_KEYS.some((key) => !onOff(raw[key])) ||
    !botLevel(raw.botLevel)
  )
    return false;
  if (!bombMode(raw.bomb)) return false;
  if (!integer(raw.powerUps, 0, ALL_POWERS)) return false;
  if (raw.jumpMode !== "single" && raw.jumpMode !== "double") return false;
  if (raw.wire !== "tip" && raw.wire !== "spiked") return false;
  if (
    raw.rules !== "free" &&
    raw.rules !== "elimination" &&
    raw.rules !== "score"
  )
    return false;
  return true;
}
export function parseTuning(raw: unknown): Tuning | undefined {
  if (!hasGameOptions(raw)) return;
  if (!isExperiment(raw.experiment)) return;
  for (const [key, [min, max]] of Object.entries(TUNING_BOUNDS))
    if (!integer(raw[key], min, max)) return;
  return {
    botLevel: raw.botLevel,
    bomb: raw.bomb,
    powerUps: raw.powerUps,
    jumpMode: raw.jumpMode,
    wire: raw.wire,
    map: raw.map,
    rules: raw.rules,
    experiment: raw.experiment,
    speed: raw.speed as number,
    jump: raw.jump as number,
    gravity: raw.gravity as number,
    air: raw.air as number,
    pull: raw.pull as number,
    range: raw.range as number,
    jumpPads: raw.jumpPads as Tuning["jumpPads"],
    lifts: raw.lifts as Tuning["lifts"],
    lowGravity: raw.lowGravity as Tuning["lowGravity"],
    electricFloor: raw.electricFloor as Tuning["electricFloor"],
    lasers: raw.lasers as Tuning["lasers"],
    bonusZone: raw.bonusZone as Tuning["bonusZone"],
  };
}
export function parseInput(raw: unknown): Input | undefined {
  if (
    !plain(raw) ||
    Object.keys(raw).length !== 9 ||
    !integer(raw.move, -1, 1) ||
    !integer(raw.aimX, -2000, 3600) ||
    !integer(raw.aimY, -4000, 3000) ||
    typeof raw.jump !== "boolean" ||
    typeof raw.drop !== "boolean" ||
    typeof raw.fire !== "boolean" ||
    typeof raw.bomb !== "boolean" ||
    typeof raw.cancelBomb !== "boolean" ||
    (raw.cancelBomb && raw.bomb) ||
    typeof raw.reset !== "boolean"
  )
    return;
  return {
    move: raw.move as Input["move"],
    jump: raw.jump,
    drop: raw.drop,
    fire: raw.fire,
    bomb: raw.bomb,
    cancelBomb: raw.cancelBomb,
    reset: raw.reset,
    aimX: raw.aimX,
    aimY: raw.aimY,
  };
}
