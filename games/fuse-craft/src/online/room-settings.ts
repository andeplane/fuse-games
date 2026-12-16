import {
  loadMap,
  type MapDefinition,
  type MatchSettings,
} from "../engine/index.js";
import { isAiStrategy, RULES, type AiStrategy } from "../engine/types.js";
import { bundledMap } from "./maps.js";

export type NeuralMode =
  "sandbox" | "combat-lab" | "skirmish" | "watch" | "versus";
export interface NeuralSettings {
  /** A local session carries its loaded map; an online room names a bundled one. */
  map?: MapDefinition;
  mapId?: string;
  slot: number;
  mode: NeuralMode;
  engine: MatchSettings;
  watchStrategies?: readonly [AiStrategy, AiStrategy];
}
const bundled = new Map<string, MapDefinition>();
/** The validated map a room plays on, whichever way its settings name it. */
export function settingsMap(settings: NeuralSettings): MapDefinition {
  if (settings.map) return settings.map;
  const id = settings.mapId ?? "";
  let map = bundled.get(id);
  if (!map) {
    map = loadMap(bundledMap(id));
    bundled.set(id, map);
  }
  return map;
}
export const record = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
function validMode(mode: unknown): mode is NeuralMode {
  return (
    mode === "sandbox" ||
    mode === "combat-lab" ||
    mode === "skirmish" ||
    mode === "watch" ||
    mode === "versus"
  );
}
function validMapSource(x: Record<string, unknown>) {
  // Exactly one map source; online versus rooms must name a bundled map.
  if (x.mapId === undefined) return x.map !== undefined && x.mode !== "versus";
  return (
    x.map === undefined &&
    typeof x.mapId === "string" &&
    bundledMap(x.mapId) !== undefined
  );
}
function validEngine(
  engine: Record<string, unknown>,
): engine is Record<string, unknown> & MatchSettings {
  const flags = ["instantConstruction", "instantResearch", "powerups"];
  return Object.entries(engine).every(([key, value]) =>
    key === "aiStrategy"
      ? isAiStrategy(value)
      : flags.includes(key) && typeof value === "boolean",
  );
}
type RoomOptions = Record<string, unknown> & {
  mode: NeuralMode;
  engine: MatchSettings;
};
function validOptions(x: unknown): x is RoomOptions {
  return (
    record(x) &&
    Number.isInteger(x.slot) &&
    Number(x.slot) >= 0 &&
    Number(x.slot) < RULES.maxPlayers &&
    validMode(x.mode) &&
    record(x.engine) &&
    validMapSource(x) &&
    validEngine(x.engine)
  );
}
function validStrategies(x: RoomOptions) {
  if (x.mode !== "watch") return x.watchStrategies === undefined;
  return (
    Array.isArray(x.watchStrategies) &&
    x.watchStrategies.length === 2 &&
    x.watchStrategies.every(isAiStrategy)
  );
}
function supportsMode(map: MapDefinition, x: RoomOptions) {
  if (!map.spawns.some((s) => s.slot === x.slot)) return false;
  return (
    map.spawns.length >= 2 || x.mode === "sandbox" || x.mode === "combat-lab"
  );
}
export function parseSettings(x: unknown): NeuralSettings | undefined {
  if (!validOptions(x) || !validStrategies(x)) return;
  try {
    const map = loadMap(
      typeof x.mapId === "string" ? bundledMap(x.mapId) : x.map,
    );
    if (!supportsMode(map, x)) return;
    return {
      ...(typeof x.mapId === "string" ? { mapId: x.mapId } : { map }),
      slot: Number(x.slot),
      mode: x.mode,
      engine: { ...x.engine },
      ...(Array.isArray(x.watchStrategies) &&
      x.watchStrategies.every(isAiStrategy)
        ? {
            watchStrategies: [
              x.watchStrategies[0]!,
              x.watchStrategies[1]!,
            ] as const,
          }
        : {}),
    };
  } catch {
    return;
  }
}
