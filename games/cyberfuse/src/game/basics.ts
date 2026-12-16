import {
  parseGameplayOptions,
  type GameplayOptions,
} from "../options/index.js";
import { CAMPAIGNS, DOGFIGHTS, WEAPONS } from "../campaign/index.js";
import { validPlayerName as validName } from "fuse-platform/player-name";

export { validName };

export { CAPACITY } from "../capacity.js";
export const MAX_WATCHERS = 7;
export const isBotId = (id: string): boolean =>
  /^bot:[1-9][0-9]{0,5}$/.test(id);
export function seatName(raw: string): string | undefined {
  const name = [...raw.trim()].slice(0, 18).join("").trim();
  return validName(name) ? name : undefined;
}
export interface CyberfuseSettings {
  display: boolean;
  mode: "campaign" | "dogfight";
  campaign?: number;
  /** Zero-based source mission selected by a campaign password. */
  startMission?: number;
  loadout?: number[];
  gameplay?: GameplayOptions;
}
export const DEFAULT_SETTINGS: CyberfuseSettings = {
  display: false,
  mode: "campaign",
};
export const plain = (raw: unknown): raw is Record<string, unknown> =>
  raw !== null && typeof raw === "object" && !Array.isArray(raw);
const SETTING_FIELDS = new Set([
  "display",
  "mode",
  "campaign",
  "loadout",
  "startMission",
  "gameplay",
]);

function validIndex(value: unknown, length: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < length
  );
}

function settingsLoadout(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length <= 3 &&
    new Set(value).size === value.length &&
    value.every((id) => validIndex(id, WEAPONS.length))
  );
}

function settingsHeader(
  raw: unknown,
): raw is Record<string, unknown> &
  Pick<CyberfuseSettings, "display" | "mode"> {
  return (
    plain(raw) &&
    Object.keys(raw).every((k) => SETTING_FIELDS.has(k)) &&
    typeof raw.display === "boolean" &&
    (raw.mode === "campaign" || raw.mode === "dogfight")
  );
}

function missionCount(mode: CyberfuseSettings["mode"], campaign = 0) {
  return mode === "campaign" ? CAMPAIGNS[campaign]!.missions.length : 1;
}

export function parseSettings(raw: unknown): CyberfuseSettings | undefined {
  if (!settingsHeader(raw)) return;
  const { campaign, loadout, startMission } = raw;
  const gameplay = parseGameplayOptions(raw.gameplay);
  if (raw.gameplay !== undefined && !gameplay) return;
  const campaigns = raw.mode === "campaign" ? CAMPAIGNS : DOGFIGHTS;
  if (campaign !== undefined && !validIndex(campaign, campaigns.length)) return;
  if (startMission !== undefined) {
    if (!validIndex(startMission, missionCount(raw.mode, campaign))) return;
  }
  if (loadout !== undefined && !settingsLoadout(loadout)) return;
  return {
    ...(gameplay ? { gameplay } : {}),
    display: raw.display,
    mode: raw.mode,
    ...(campaign !== undefined ? { campaign } : {}),
    ...(startMission !== undefined ? { startMission } : {}),
    ...(loadout !== undefined ? { loadout: [...loadout] } : {}),
  };
}
export const UP = 1,
  RIGHT = 2,
  DOWN = 4,
  LEFT = 8,
  FIRE = 16,
  SPECIAL = 32;
export const validBits = (raw: unknown): raw is number =>
  typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw < 64;
