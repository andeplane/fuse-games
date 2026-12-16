/** Handle IRC numeric replies, including registration, LIST and NAMES. */
import { ircEquals } from "./casemap";
import { type IrcMessage, line } from "./message";
import {
  type LineKind,
  type SessionState,
  STATUS_ID,
  MAX_LIST_ENTRIES,
  type Reduction,
  channelId,
  queryId,
  findWindow,
  ensureWindow,
  addLine,
  addActiveLine,
  updateWindow,
  messageTime,
} from "./windows";
import {
  parseNamesEntry,
  parseISupport,
  parseModeChanges,
  setMembers,
  applyChannelModes,
} from "./members";
/** The text of a numeric reply after our own nick, joined as the server meant it. */
function numericText(message: IrcMessage): string {
  return message.params.slice(1).join(" ");
}

function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}day${days === 1 ? "" : "s"}`);
  if (hours > 0) parts.push(`${hours}hr${hours === 1 ? "" : "s"}`);
  if (minutes > 0) parts.push(`${minutes}min${minutes === 1 ? "" : "s"}`);
  parts.push(`${secs}sec${secs === 1 ? "" : "s"}`);
  return parts.join(" ");
}

/** The next nick to try when ours is taken while registering: the alternative, then underscores, then Guest####. */
export function nextNickAttempt(
  state: SessionState,
  random: () => number,
): string {
  const attempt = state.nickAttempts;
  if (
    attempt === 0 &&
    state.altNick.length > 0 &&
    !ircEquals(state.altNick, state.nick)
  )
    return state.altNick;
  if (attempt < 3)
    return `${state.wantedNick.slice(0, 13)}${"_".repeat(attempt + 1)}`;
  return guestNick(random);
}

export function guestNick(random: () => number): string {
  return `Guest${String(Math.floor(random() * 10000)).padStart(4, "0")}`;
}
type NumericLine = {
  target: "active" | "status";
  kind: LineKind;
  format(params: readonly string[]): string;
};

/** Replies that only append a line. State changes and outgoing commands are handled below. */
const LINE_REPLIES: readonly (NumericLine & { codes: readonly string[] })[] = [
  {
    codes: ["375", "372", "376"],
    target: "status",
    kind: "motd",
    format: (params) => params[1] ?? "",
  },
  {
    codes: ["306"],
    target: "active",
    kind: "info",
    format: (params) => `* ${params[1] ?? ""}`,
  },
  {
    codes: ["311"],
    target: "active",
    kind: "whois",
    format: ([, nick = "", user = "", host = "", , realname = ""]) =>
      `${nick} is ${user}@${host} * ${realname}`,
  },
  {
    codes: ["312"],
    target: "active",
    kind: "whois",
    format: ([, nick = "", server = "", info = ""]) =>
      `${nick} using ${server} ${info}`,
  },
  {
    codes: ["313", "330", "338", "378", "671"],
    target: "active",
    kind: "whois",
    format: (params) => params.slice(1).join(" "),
  },
  {
    codes: ["317"],
    target: "active",
    kind: "whois",
    format([, nick = "", idle = "0", signon]) {
      const since =
        signon && /^\d+$/.test(signon)
          ? `, signon: ${new Date(Number(signon) * 1000).toUTCString()}`
          : "";
      return `${nick} has been idle ${formatDuration(Number(idle))}${since}`;
    },
  },
  {
    codes: ["318"],
    target: "active",
    kind: "whois",
    format: (params) => `${params[1] ?? ""} End of /WHOIS list.`,
  },
  {
    codes: ["319"],
    target: "active",
    kind: "whois",
    format: (params) => `${params[1] ?? ""} on ${params[2] ?? ""}`,
  },
  {
    codes: [
      "401",
      "403",
      "404",
      "406",
      "441",
      "442",
      "443",
      "471",
      "473",
      "474",
      "475",
      "477",
      "482",
    ],
    target: "active",
    kind: "error",
    format: (params) => `* ${params.slice(1).join(" ")}`,
  },
  {
    codes: ["421"],
    target: "active",
    kind: "error",
    format: (params) => `* ${params[1] ?? ""}: Unknown command`,
  },
  {
    codes: ["900", "903"],
    target: "status",
    kind: "info",
    format: (params) => params[params.length - 1] ?? "",
  },
];
const NUMERIC_LINES = new Map<string, NumericLine>(
  LINE_REPLIES.flatMap((reply) =>
    reply.codes.map((code) => [code, reply] as const),
  ),
);

type NumericState = (
  state: SessionState,
  params: readonly string[],
  time: number,
) => SessionState;

const NUMERIC_STATE = new Map<string, NumericState>([
  // LIST starts a refresh, receives rows, and marks it complete.
  [
    "321",
    (state) =>
      ensureWindow(
        { ...state, list: { entries: [], demo: false, complete: false } },
        "list",
        "Channels List",
      ),
  ],
  [
    "322",
    (state, params) => {
      const [, channel = "", users = "0", topic = ""] = params;
      if (state.list.entries.length >= MAX_LIST_ENTRIES) return state;
      const next = ensureWindow(state, "list", "Channels List");
      return {
        ...next,
        list: {
          ...next.list,
          demo: false,
          entries: [
            ...next.list.entries,
            { channel, users: Number(users) || 0, topic },
          ],
        },
      };
    },
  ],
  ["323", (state) => ({ ...state, list: { ...state.list, complete: true } })],
  // Channel metadata and the multi-line NAMES reply.
  [
    "324",
    (state, params) => {
      const [, channel = "", modes = "", ...rest] = params;
      const id = channelId(channel);
      const changes = parseModeChanges(modes, rest, state.support);
      return updateWindow(state, id, (window) =>
        applyChannelModes({ ...window, modes: "" }, changes, state.support),
      );
    },
  ],
  ["329", (state) => state],
  [
    "331",
    (state, params, time) =>
      addLine(
        state,
        channelId(params[1] ?? ""),
        "topic",
        "* No topic is set",
        time,
      ),
  ],
  [
    "332",
    (state, params, time) => {
      const [, channel = "", topic = ""] = params;
      const id = channelId(channel);
      const next = updateWindow(state, id, (window) => ({ ...window, topic }));
      return addLine(next, id, "topic", `* Topic is '${topic}'`, time);
    },
  ],
  [
    "333",
    (state, params, time) => {
      const [, channel = "", setter = "", when] = params;
      const date =
        when && /^\d+$/.test(when)
          ? ` on ${new Date(Number(when) * 1000).toUTCString()}`
          : "";
      return addLine(
        state,
        channelId(channel),
        "topic",
        `* Set by ${setter.split("!")[0] ?? setter}${date}`,
        time,
      );
    },
  ],
  [
    "353",
    (state, params) => {
      const channel = params[2] ?? "";
      const id = channelId(channel);
      const entries = (params[3] ?? "")
        .split(" ")
        .filter((entry) => entry.length > 0)
        .map((entry) => parseNamesEntry(entry, state.support));
      return {
        ...state,
        pendingNames: {
          ...state.pendingNames,
          [id]: [...(state.pendingNames[id] ?? []), ...entries],
        },
      };
    },
  ],
  [
    "366",
    (state, params) => {
      const id = channelId(params[1] ?? "");
      const pending = state.pendingNames[id];
      const { [id]: _done, ...rest } = state.pendingNames;
      const next = pending
        ? updateWindow(state, id, (window) =>
            setMembers(window, [...pending], state.support),
          )
        : state;
      return { ...next, pendingNames: rest };
    },
  ],
]);

export function onNumeric(
  state: SessionState,
  message: IrcMessage,
  now: number,
  random: () => number,
): Reduction {
  const time = messageTime(message, now);
  const params = message.params;
  const text = numericText(message);
  const status = (kind: LineKind, value: string, s = state) =>
    addLine(s, STATUS_ID, kind, value, time);
  const active = (kind: LineKind, value: string, s = state) =>
    addActiveLine(s, kind, value, time);
  const reply = NUMERIC_LINES.get(message.command);
  if (reply) {
    const append = reply.target === "status" ? status : active;
    return { state: append(reply.kind, reply.format(params)), send: [] };
  }
  const fold = NUMERIC_STATE.get(message.command);
  if (fold) return { state: fold(state, params, time), send: [] };
  switch (message.command) {
    case "001": {
      const nick = params[0] ?? state.nick;
      return {
        state: status("info", params[1] ?? text, {
          ...state,
          phase: "online",
          nick,
          nickAttempts: 0,
        }),
        send: [],
      };
    }
    case "005": {
      const support = parseISupport(state.support, params.slice(1, -1));
      return { state: status("info", text, { ...state, support }), send: [] };
    }
    case "221":
      return {
        state: { ...state, userModes: (params[1] ?? "").replace(/^\+/, "") },
        send: [],
      };
    case "301": {
      const [, nick = "", reason = ""] = params;
      const window = findWindow(state, queryId(nick));
      return {
        state: addLine(
          state,
          window ? window.id : state.activeId,
          "whois",
          `${nick} is away: ${reason}`,
          time,
        ),
        send: [],
      };
    }
    case "305":
      return {
        state: active("info", `* ${params[1] ?? ""}`, {
          ...state,
          away: undefined,
        }),
        send: [],
      };
    case "432":
    case "433":
    case "436": {
      const taken = params[1] ?? "";
      if (state.phase === "registering") {
        const nick = nextNickAttempt(state, random);
        const next = status(
          "error",
          `* ${taken} ${params[2] ?? "Nickname is already in use"}, trying ${nick}`,
          {
            ...state,
            nick,
            nickAttempts: state.nickAttempts + 1,
          },
        );
        return { state: next, send: [line("NICK", nick)] };
      }
      return {
        state: active(
          "error",
          `* ${taken}: ${params[2] ?? "Nickname is already in use"}`,
        ),
        send: [],
      };
    }
    default: {
      // Errors (4xx/5xx) go where the user is looking; the rest of the welcome burst is Status.
      const code = Number(message.command);
      if (code >= 400 && code < 600)
        return { state: active("error", `* ${text}`), send: [] };
      return { state: status("info", text), send: [] };
    }
  }
}
