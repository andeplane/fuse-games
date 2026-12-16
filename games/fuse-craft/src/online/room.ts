import {
  isManagementEntry,
  uint32,
  type ManagementEntry,
  type SeatRecord,
  type Stage,
} from "fuse-netcode";
import { isAction, type Action, type World } from "../engine/index.js";
import { RULES } from "../engine/types.js";
import { type CraftDecision } from "./result.js";
import { type HistoryReceipt } from "fuse-platform/history-api";
import { parseSettings, type NeuralSettings } from "./room-settings.js";

export const ROSTER_ID = /^[-a-zA-Z0-9_]{1,64}$/;
export interface NeuralRoom {
  tick: number;
  matchId: string;
  stage: Stage;
  seats: Map<string, SeatRecord>;
  settings: NeuralSettings;
  world: World;
  decided: CraftDecision | null;
  history: HistoryReceipt[];
}
export type PlayEntry = [number, number, 1, string, Action];
export type NeuralEntry = ManagementEntry<NeuralSettings> | PlayEntry;
export const name = (s: string) => s.trim().slice(0, 32) || undefined;
export const avatar = (x: unknown): x is string => x === "brain";
export function isEntry(x: unknown): x is NeuralEntry {
  return (
    isManagementEntry(x, {
      capacity: RULES.maxPlayers,
      name: (value) => typeof value === "string" && name(value) === value,
      avatar,
      settings: (value) => parseSettings(value) !== undefined,
    }) ||
    (Array.isArray(x) &&
      x.length === 5 &&
      uint32(x[0]) &&
      x[0] > 0 &&
      uint32(x[1]) &&
      x[1] > 0 &&
      x[2] === 1 &&
      typeof x[3] === "string" &&
      x[3].length > 0 &&
      x[3].length <= 128 &&
      isAction(x[4]))
  );
}
export const MAX_WATCHERS = 4;
