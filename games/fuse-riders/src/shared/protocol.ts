import { isAvatarId, type AvatarId } from "../engine/avatar-id.js";
import type { GameEvent, WorldView } from "../engine/view.js";
import { trimmedRiderName } from "../engine/rider-name.js";

export type { AvatarId } from "../engine/avatar-id.js";
// The engine publishes what a screen sees and what a tick reports; the LAN wire only names them.
export type { GameEvent, WorldView } from "../engine/view.js";
export type {
  ArenaMapId,
  Obstacle,
  ObstacleKind,
} from "../engine/arena-map.js";
export type {
  RoundPlacement,
  SessionLeaderboardEntry,
} from "../engine/leaderboard.js";
export type {
  MatchDeathCause,
  MatchDeathCounts,
  MatchPlayerStats,
} from "../engine/match-stats.js";
export type { FlightPoint } from "../engine/launch-modifiers.js";
export type { Moment, MomentKind } from "../engine/moments.js";
export type {
  DecidedRound,
  RoundShot,
  ShotKill,
  Weapon,
} from "../engine/shot-log.js";

// The primitives the simulation itself is written in are the engine's; the wire vocabulary re-exports them.
import type {
  BlastCircle,
  BombAction,
  PlayerId,
  TrailSegment,
} from "../engine/primitives.js";
export type {
  BlastCircle,
  BombAction,
  BombActionCommand,
  PlayerId,
  TrailSegment,
} from "../engine/primitives.js";
export type PlayerToken = string;
export type ClientMessage =
  | {
      type: "join";
      name: string;
      playerToken?: PlayerToken;
      avatarId?: AvatarId;
    }
  | {
      type: "input";
      seq: number;
      left: boolean;
      right: boolean;
      bomb: boolean;
      bombAction?: BombAction;
    }
  | { type: "setAvatar"; avatarId: AvatarId }
  | { type: "heartbeat" }
  | { type: "ping"; id: number; sentAt: number }
  | { type: "leave" }
  | { type: "hostAuth"; token: string }
  | { type: "hostAction"; action: "start" | "nextRound" | "rematch" | "lobby" }
  | { type: "hostBot"; action: "add" | "remove"; id?: string };
export type ErrorCode =
  | "invalid_message"
  | "full"
  | "unauthorized"
  | "stale"
  | "invalid_phase"
  | "not_enough_players";
export type ServerMessage =
  | {
      type: "joined";
      playerId: PlayerId;
      playerToken: PlayerToken;
      slot: number;
      color: string;
      nextInputSeq: number;
    }
  | { type: "hostAuthenticated" }
  | { type: "pong"; id: number; sentAt: number }
  | { type: "inputAck"; seq: number; appliedTick: number }
  | {
      type: "snapshot";
      matchId: string;
      round: number;
      tick: number;
      state: WorldView;
    }
  | {
      type: "event";
      matchId: string;
      round: number;
      tick: number;
      event: GameEvent;
    }
  | { type: "error"; code: ErrorCode };

type Fields = Record<string, unknown>;
const MAX_CLIENT_MESSAGE_CHARS = 2048;
const MAX_BOT_ID_CHARS = 128;
const keys = (v: Fields, ...allowed: string[]) =>
  Object.keys(v).every((k) => allowed.includes(k));
const token = (x: unknown) =>
  typeof x === "string" && /^[a-f0-9]{32,64}$/.test(x);
function joinMessage(v: Fields): ClientMessage | null {
  if (
    !keys(v, "type", "name", "playerToken", "avatarId") ||
    trimmedRiderName(v.name) === undefined ||
    (v.playerToken !== undefined && !token(v.playerToken)) ||
    (v.avatarId !== undefined && !isAvatarId(v.avatarId))
  )
    return null;
  return {
    type: "join",
    name: trimmedRiderName(v.name)!,
    ...(v.playerToken ? { playerToken: v.playerToken as string } : {}),
    ...(isAvatarId(v.avatarId) ? { avatarId: v.avatarId } : {}),
  };
}
function validGesture({ bombAction, bomb }: Fields) {
  switch (bombAction) {
    case undefined:
      return true;
    case "press":
      return bomb === true;
    case "release":
    case "cancel":
      return bomb === false;
    default:
      return false;
  }
}
function inputMessage(v: Fields): ClientMessage | null {
  if (
    !keys(v, "type", "seq", "left", "right", "bomb", "bombAction") ||
    !Number.isSafeInteger(v.seq) ||
    (v.seq as number) < 0 ||
    !["left", "right", "bomb"].every((k) => typeof v[k] === "boolean")
  )
    return null;
  if (!validGesture(v)) return null;
  return v as Extract<ClientMessage, { type: "input" }>;
}
function pingMessage(v: Fields): ClientMessage | null {
  return keys(v, "type", "id", "sentAt") &&
    Number.isSafeInteger(v.id) &&
    (v.id as number) >= 0 &&
    typeof v.sentAt === "number" &&
    Number.isFinite(v.sentAt) &&
    v.sentAt >= 0
    ? (v as ClientMessage)
    : null;
}
function botMessage(v: Fields): ClientMessage | null {
  return keys(v, "type", "action", "id") &&
    (v.action === "add"
      ? v.id === undefined
      : v.action === "remove" &&
        typeof v.id === "string" &&
        /^bot:[0-9]+$/.test(v.id) &&
        v.id.length <= MAX_BOT_ID_CHARS)
    ? (v as ClientMessage)
    : null;
}

function hostMessage(v: Fields): ClientMessage | null {
  switch (v.type) {
    case "hostAuth":
      return keys(v, "type", "token") && token(v.token)
        ? (v as ClientMessage)
        : null;
    case "hostBot":
      return botMessage(v);
    case "hostAction":
      return keys(v, "type", "action") &&
        ["start", "nextRound", "rematch", "lobby"].includes(v.action as string)
        ? (v as ClientMessage)
        : null;
    default:
      return null;
  }
}
// Reject extra fields as well as invalid values: a message is an intent, never game state.
export function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > MAX_CLIENT_MESSAGE_CHARS) return null;
  let v: Fields;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return decodeClientMessage(v);
}
function decodeClientMessage(v: Fields): ClientMessage | null {
  switch (v.type) {
    case "join":
      return joinMessage(v);
    case "input":
      return inputMessage(v);
    case "setAvatar":
      return keys(v, "type", "avatarId") && isAvatarId(v.avatarId)
        ? (v as ClientMessage)
        : null;
    case "heartbeat":
    case "leave":
      return keys(v, "type") ? (v as ClientMessage) : null;
    case "ping":
      return pingMessage(v);
    default:
      return hostMessage(v);
  }
}
