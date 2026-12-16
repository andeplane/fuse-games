import { isRoomCode } from "../network/roomCode";
import { isDefragWindowContent } from "../defrag/defragWindowContent";
import { isGameId } from "../retro/gameIds";
import { isMediaStreamId } from "../mediaplayer/streams";
import type {
  ControlPanelApplet,
  WindowContent,
  WindowKind,
  WindowState,
} from "./appState";
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const APPLETS = new Set<string>([
  "home",
  "display",
  "system",
  "assistant",
  "keyboard",
  "games",
  "sounds",
]);

export function isControlPanelApplet(
  value: unknown,
): value is ControlPanelApplet {
  return typeof value === "string" && APPLETS.has(value);
}

type WindowCheck = (value: Record<string, unknown>) => boolean;
const noOptions: WindowCheck = () => true;
/** Persisted windows validate their own payload before the desktop restores them. */
const WINDOW_CHECKS: Record<WindowKind, WindowCheck> = {
  wallpaper: noOptions,
  about: noOptions,
  winamp: noOptions,
  retroFolder: noOptions,
  launcher: noOptions,
  napster: noOptions,
  network: noOptions,
  friends: noOptions,
  taskmanager: noOptions,
  dcpp: noOptions,
  recyclebin: noOptions,
  run: noOptions,
  fusegame: (value) =>
    typeof value.gameId === "string" &&
    value.gameId.length > 0 &&
    (value.room === undefined || isRoomCode(value.room)),
  retro: (value) => isGameId(value.game),
  controlpanel: (value) =>
    isControlPanelApplet(value.applet) &&
    (value.tab === undefined || typeof value.tab === "string"),
  roomgame: (value) =>
    typeof value.gameId === "string" &&
    value.gameId.length > 0 &&
    isRoomCode(value.code),
  dialog: (value) =>
    typeof value.title === "string" &&
    typeof value.message === "string" &&
    (value.icon === "warning" || value.icon === "info"),
  paint: (value) =>
    (value.fileName === undefined || typeof value.fileName === "string") &&
    (value.sourceUrl === undefined || typeof value.sourceUrl === "string"),
  explorer: (value) => typeof value.location === "string",
  defrag: (value) => isDefragWindowContent(value),
  mirc: (value) =>
    value.caption === undefined || typeof value.caption === "string",
  notepadpp: (value) =>
    Array.isArray(value.paths) &&
    value.paths.every((path) => typeof path === "string") &&
    (value.activePath === undefined || typeof value.activePath === "string"),
  mediaplayer: (value) =>
    typeof value.file === "string" &&
    value.file.length > 0 &&
    (value.launches === undefined || typeof value.launches === "string") &&
    (value.stream === undefined || isMediaStreamId(value.stream)),
  dialup: (value) =>
    value.then === undefined ||
    (isRecord(value.then) && isWindowContent(value.then)),
  halloffame: (value) =>
    value.gameId === undefined || typeof value.gameId === "string",
  im: (value) =>
    typeof value.accountId === "string" &&
    /^[0-9a-f]{20}$/.test(value.accountId) &&
    typeof value.buddyId === "string" &&
    /^[0-9a-f]{20}$/.test(value.buddyId) &&
    typeof value.name === "string" &&
    value.name.length <= 80,
};
function isWindowKind(kind: unknown): kind is WindowKind {
  return typeof kind === "string" && Object.hasOwn(WINDOW_CHECKS, kind);
}
function isWindowContent(
  value: Record<string, unknown>,
): value is Record<string, unknown> & WindowContent {
  const { kind } = value;
  return isWindowKind(kind) && WINDOW_CHECKS[kind](value);
}

export function isWindowState(value: unknown): value is WindowState {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.minimized === "boolean" &&
    typeof value.maximized === "boolean" &&
    isWindowContent(value)
  );
}
