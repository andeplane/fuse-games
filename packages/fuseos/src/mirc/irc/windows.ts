import type { IrcMessage } from "./message";
/** Session state, window identities, activity and bounded scrollback. */
import { ircLower } from "./casemap";
export type LineKind =
  | "text"
  | "own"
  | "action"
  | "notice"
  | "join"
  | "part"
  | "quit"
  | "kick"
  | "mode"
  | "topic"
  | "nick"
  | "info"
  | "error"
  | "motd"
  | "ctcp"
  | "whois"
  | "invite";

export type ChatLine = {
  id: number;
  /** Milliseconds since the epoch: the server's `time` tag when it sent one, otherwise receipt. */
  time: number;
  kind: LineKind;
  /** The text as drawn, mIRC control codes included (`<nick> hello`, `* Joins: nick (u@h)`). */
  text: string;
  /** The line mentions the user's nick (drawn as a highlight, and flags the window in the switchbar). */
  highlight?: boolean;
};

export type Member = {
  nick: string;
  /** Prefix symbols held, highest rank first (`@`, `@+`, `+`, or empty). */
  prefixes: string;
  /** user@host when the server told us (a JOIN, a WHO); used in the part and quit lines. */
  userhost?: string;
};

export type ChatWindowKind = "status" | "channel" | "query" | "list";

/** Switchbar colouring for a window that is not active: nothing new, an event, a message, a highlight. */
export type Activity = 0 | 1 | 2 | 3;

export type ChatWindow = {
  id: string;
  kind: ChatWindowKind;
  name: string;
  lines: readonly ChatLine[];
  topic: string;
  /** Channel modes without the leading `+` (`nt`, `ntk`). */
  modes: string;
  members: readonly Member[];
  /** Whether we are in the channel (a kicked or parted channel window stays open, greyed). */
  joined: boolean;
  activity: Activity;
};

export type ListEntry = { channel: string; users: number; topic: string };

export type ConnectionPhase =
  "offline" | "connecting" | "registering" | "online";

export type ServerSupport = {
  /** PREFIX=(qaohv)~&@%+ split into its mode letters and their symbols, highest first. */
  prefixModes: string;
  prefixSymbols: string;
  chantypes: string;
  /** CHANMODES=A,B,C,D: list modes, always-param, param-when-set, never-param. */
  chanmodes: readonly [string, string, string, string];
  network?: string;
};

export type SessionState = {
  phase: ConnectionPhase;
  /** The network chosen in the server list (EFnet, Ergo, ...). */
  network: string;
  /** host:port shown in the title and status lines. */
  server: string;
  nick: string;
  /** The nick asked for, and the alternative from the Connect options, for a collision during registration. */
  wantedNick: string;
  altNick: string;
  nickAttempts: number;
  userModes: string;
  away?: string;
  windows: readonly ChatWindow[];
  activeId: string;
  list: { entries: readonly ListEntry[]; demo: boolean; complete: boolean };
  support: ServerSupport;
  /** IRCv3 capabilities the server acknowledged. */
  caps: readonly string[];
  /** Capabilities offered in a multi-line CAP LS reply, still being collected. */
  capsOffered: readonly string[];
  /** NAMES replies collected for a channel until 366 ends them. */
  pendingNames: Readonly<Record<string, readonly Member[]>>;
  nextLineId: number;
};

export const STATUS_ID = "status";
export const LIST_ID = "list";
/** Each window keeps this many lines, like mIRC's buffer setting. */
export const MAX_LINES = 500;
/** The channels list is bounded however long the server's LIST is. */
export const MAX_LIST_ENTRIES = 5000;
/** The capabilities this client understands, requested when offered. */
export const WANTED_CAPS = ["multi-prefix", "server-time", "away-notify"];

export const DEFAULT_SUPPORT: ServerSupport = {
  prefixModes: "ov",
  prefixSymbols: "@+",
  chantypes: "#&",
  chanmodes: ["beI", "k", "l", "imnpst"],
};

export type Reduction = { state: SessionState; send: readonly string[] };

export function channelId(name: string): string {
  return `chan:${ircLower(name)}`;
}

export function queryId(nick: string): string {
  return `query:${ircLower(nick)}`;
}

export function initialSession(nick: string, altNick: string): SessionState {
  return {
    phase: "offline",
    network: "",
    server: "",
    nick,
    wantedNick: nick,
    altNick,
    nickAttempts: 0,
    userModes: "",
    windows: [
      {
        id: STATUS_ID,
        kind: "status",
        name: "Status",
        lines: [],
        topic: "",
        modes: "",
        members: [],
        joined: false,
        activity: 0,
      },
    ],
    activeId: STATUS_ID,
    list: { entries: [], demo: false, complete: false },
    support: DEFAULT_SUPPORT,
    caps: [],
    capsOffered: [],
    pendingNames: {},
    nextLineId: 1,
  };
}

export function isChannelName(name: string, support: ServerSupport): boolean {
  return name.length > 1 && support.chantypes.includes(name[0] as string);
}

export function findWindow(
  state: SessionState,
  id: string,
): ChatWindow | undefined {
  return state.windows.find((window) => window.id === id);
}

export function updateWindow(
  state: SessionState,
  id: string,
  update: (window: ChatWindow) => ChatWindow,
): SessionState {
  return {
    ...state,
    windows: state.windows.map((window) =>
      window.id === id ? update(window) : window,
    ),
  };
}

/** Opens a channel, query or list window if it is not open yet. Does not activate it. */
export function ensureWindow(
  state: SessionState,
  kind: ChatWindowKind,
  name: string,
): SessionState {
  const id =
    kind === "channel"
      ? channelId(name)
      : kind === "query"
        ? queryId(name)
        : kind === "list"
          ? LIST_ID
          : STATUS_ID;
  if (findWindow(state, id)) return state;
  return {
    ...state,
    windows: [
      ...state.windows,
      {
        id,
        kind,
        name,
        lines: [],
        topic: "",
        modes: "",
        members: [],
        joined: false,
        activity: 0,
      },
    ],
  };
}

export function activate(state: SessionState, id: string): SessionState {
  if (!findWindow(state, id)) return state;
  return updateWindow({ ...state, activeId: id }, id, (window) => ({
    ...window,
    activity: 0,
  }));
}

function activityFor(kind: LineKind, highlight: boolean): Activity {
  if (highlight) return 3;
  return kind === "text" || kind === "action" || kind === "notice" ? 2 : 1;
}

/** Appends a line to a window (Status when the window is not open), bounded to MAX_LINES. */
export function addLine(
  state: SessionState,
  windowId: string,
  kind: LineKind,
  text: string,
  time: number,
  highlight = false,
): SessionState {
  const target = findWindow(state, windowId) ? windowId : STATUS_ID;
  const entry: ChatLine = { id: state.nextLineId, time, kind, text };
  if (highlight) entry.highlight = true;
  return updateWindow(
    { ...state, nextLineId: state.nextLineId + 1 },
    target,
    (window) => {
      const lines = [...window.lines, entry];
      const activity = activityFor(kind, highlight);
      return {
        ...window,
        lines:
          lines.length > MAX_LINES
            ? lines.slice(lines.length - MAX_LINES)
            : lines,
        activity:
          state.activeId === target
            ? 0
            : (Math.max(window.activity, activity) as Activity),
      };
    },
  );
}

/** A line in the active window (mIRC's default for notices, errors and whois replies). */
export function addActiveLine(
  state: SessionState,
  kind: LineKind,
  text: string,
  time: number,
): SessionState {
  // The Channels List shows no text, so what would land there goes to Status.
  const target = state.activeId === LIST_ID ? STATUS_ID : state.activeId;
  return addLine(state, target, kind, text, time);
}

/** Every window gets the line (a disconnect, your own nick change). */
export function addLineEverywhere(
  state: SessionState,
  kind: LineKind,
  text: string,
  time: number,
): SessionState {
  return state.windows.reduce(
    (acc, window) =>
      window.kind === "list" ? acc : addLine(acc, window.id, kind, text, time),
    state,
  );
}

export function messageTime(message: IrcMessage, now: number): number {
  const tag = message.tags.time;
  if (typeof tag !== "string") return now;
  const parsed = Date.parse(tag);
  return Number.isNaN(parsed) ? now : parsed;
}
