/** Strict, bounded native-AI checkpoints. Path graphs use compact numeric tuples. */
import { decodeSearch, encodeSearch } from "./ai-search-codec.js";
import {
  integer,
  record,
  keys,
  native,
  point,
  points,
  tuple,
} from "./ai-checkpoint-values.js";
import {
  NATIVE_AI_EPOCH_MS,
  type NativeAiShared,
  type NativeAiState,
} from "./ai-state.js";

const TIME_KEYS = [
  "stuckMs",
  "stuckPauseAtMs",
  "lastThinkMs",
  "lastFaceMs",
  "badAimMs",
  "lastShootMs",
  "lastJumpMs",
  "lastWeaponChangeMs",
  "lastPathCreatedMs",
  "lastRandomChangeMs",
  "lastGoBackMs",
  "lastCarveMs",
  "ropeAttachedMs",
  "ropeFlightMs",
  "searchStartedAtMs",
  "spawnedAtMs",
] as const;
const POINT_KEYS = [
  "bonusPosition",
  "targetPosition",
  "stuckPosition",
  "lastShootTarget",
] as const;
const AI_KEYS = [
  "difficulty",
  "gameType",
  "mode",
  "targetType",
  "targetWormId",
  "bonusId",
  "stuck",
  "randomSpread",
  "pathFinished",
  "search",
  "path",
  "currentNode",
  ...TIME_KEYS,
  ...POINT_KEYS,
] as const;
const member = (raw: unknown): raw is string =>
  typeof raw === "string" &&
  /^[\w:.-]{1,64}$/.test(raw) &&
  !(raw in Object.prototype);
export function encodeNativeAi(ai: NativeAiState | null): unknown {
  if (!ai) return null;
  return {
    ...ai,
    bonusPosition: tuple(ai.bonusPosition),
    targetPosition: tuple(ai.targetPosition),
    stuckPosition: tuple(ai.stuckPosition),
    lastShootTarget: tuple(ai.lastShootTarget),
    path: ai.path.map(tuple),
    search: encodeSearch(ai.search),
  };
}
function validTargetType(type: unknown): type is NativeAiState["targetType"] {
  return (
    type === "none" ||
    type === "worm" ||
    type === "bonus" ||
    type === "position"
  );
}
function validGameType(type: unknown): type is NativeAiState["gameType"] {
  return type === "other" || type === "rifles" || type === "100lt";
}
function decodeAiMode(raw: Record<string, unknown>) {
  const {
    difficulty,
    gameType,
    mode,
    targetType,
    targetWormId,
    bonusId,
    stuck,
    randomSpread,
    pathFinished,
    currentNode,
  } = raw;
  if (
    !integer(difficulty, 0, 3) ||
    !validGameType(gameType) ||
    (mode !== "think" && mode !== "moving") ||
    !validTargetType(targetType) ||
    !(targetWormId === null || member(targetWormId)) ||
    !(bonusId === null || integer(bonusId, 0, 31)) ||
    typeof stuck !== "boolean" ||
    !integer(randomSpread, -13, 13) ||
    Object.is(randomSpread, -0) ||
    typeof pathFinished !== "boolean"
  )
    return;
  return {
    difficulty: difficulty as NativeAiState["difficulty"],
    gameType,
    mode,
    targetType,
    targetWormId,
    bonusId,
    stuck,
    randomSpread,
    pathFinished,
    currentNode,
  } as const;
}

function decodePositions(raw: Record<string, unknown>) {
  const bonusPosition = point(raw.bonusPosition),
    targetPosition = point(raw.targetPosition),
    stuckPosition = point(raw.stuckPosition),
    lastShootTarget = point(raw.lastShootTarget);
  if (!bonusPosition || !targetPosition || !stuckPosition || !lastShootTarget)
    return;
  return { bonusPosition, targetPosition, stuckPosition, lastShootTarget };
}

export function decodeNativeAi(
  raw: unknown,
  elapsedMs: number,
  width: number,
  height: number,
): NativeAiState | null | undefined {
  if (raw === null) return null;
  if (!record(raw) || !keys(raw, AI_KEYS)) return;
  const now = elapsedMs + NATIVE_AI_EPOCH_MS;
  const state = decodeAiMode(raw);
  if (!state) return;
  const { currentNode, pathFinished } = state;
  const clockValues = TIME_KEYS.map((key) => raw[key]);
  if (!clockValues.every((value) => integer(value, 0, now))) return;
  const positions = decodePositions(raw);
  const path = points(raw.path),
    search = decodeSearch(raw.search, now, { width, height });
  if (!positions || !path || !search) return;
  if (pathFinished && search.status === "searching") return;
  if (currentNode !== null && !integer(currentNode, 0, path.length - 1)) return;
  if (currentNode === null && path.length !== 0) return;
  const readTime = (key: (typeof TIME_KEYS)[number]): number =>
    clockValues[TIME_KEYS.indexOf(key)]!;
  return {
    ...state,
    currentNode,
    ...positions,
    path,
    search,
    stuckMs: readTime("stuckMs"),
    stuckPauseAtMs: readTime("stuckPauseAtMs"),
    lastThinkMs: readTime("lastThinkMs"),
    lastFaceMs: readTime("lastFaceMs"),
    badAimMs: readTime("badAimMs"),
    lastShootMs: readTime("lastShootMs"),
    lastJumpMs: readTime("lastJumpMs"),
    lastWeaponChangeMs: readTime("lastWeaponChangeMs"),
    lastPathCreatedMs: readTime("lastPathCreatedMs"),
    lastRandomChangeMs: readTime("lastRandomChangeMs"),
    lastGoBackMs: readTime("lastGoBackMs"),
    lastCarveMs: readTime("lastCarveMs"),
    ropeAttachedMs: readTime("ropeAttachedMs"),
    ropeFlightMs: readTime("ropeFlightMs"),
    searchStartedAtMs: readTime("searchStartedAtMs"),
    spawnedAtMs: readTime("spawnedAtMs"),
  };
}
export function encodeNativeAiShared(shared: NativeAiShared): NativeAiShared {
  return {
    ...shared,
    angleNoise: [...shared.angleNoise],
    trajectoryNoise: [...shared.trajectoryNoise],
  };
}
export function decodeNativeAiShared(
  raw: unknown,
  elapsedMs: number,
): NativeAiShared | undefined {
  if (
    !record(raw) ||
    !keys(raw, [
      "angleNoise",
      "angleNoiseAtMs",
      "trajectoryNoise",
      "trajectoryNoiseAtMs",
    ])
  )
    return;
  const { angleNoise, angleNoiseAtMs, trajectoryNoise, trajectoryNoiseAtMs } =
    raw;
  const now = elapsedMs + NATIVE_AI_EPOCH_MS;
  if (
    !Array.isArray(angleNoise) ||
    angleNoise.length !== 3 ||
    !angleNoise.every((v) => native(v) && Math.abs(v) <= 50) ||
    !Array.isArray(trajectoryNoise) ||
    trajectoryNoise.length !== 4 ||
    !trajectoryNoise.every((v) => native(v) && Math.abs(v) <= 1) ||
    !integer(angleNoiseAtMs, 0, now) ||
    !integer(trajectoryNoiseAtMs, 0, now)
  )
    return;
  return {
    angleNoise: [angleNoise[0], angleNoise[1], angleNoise[2]],
    angleNoiseAtMs,
    trajectoryNoise: [
      trajectoryNoise[0],
      trajectoryNoise[1],
      trajectoryNoise[2],
      trajectoryNoise[3],
    ],
    trajectoryNoiseAtMs,
  };
}
