/**
 * The client's model of one IRC connection — windows, nicklists, topics, the list of channels — and the
 * pure reducer that folds server messages into it. No timers, sockets or randomness live here: the
 * reducer returns the lines to send back (PONG, CTCP replies, the next nick to try) and `client.ts`
 * does the sending.
 */
import type { IrcMessage } from "./message";
import { line } from "./message";
import {
  type SessionState,
  STATUS_ID,
  WANTED_CAPS,
  type Reduction,
  channelId,
  isChannelName,
  addLine,
  addActiveLine,
  updateWindow,
  messageTime,
} from "./windows";
import { parseModeChanges, applyChannelModes } from "./members";
import { onNumeric } from "./numericReplies";
import { onPrivmsg } from "./privateMessages";
import { onJoin, onPart, onQuit, onNick, onKick } from "./presence";
export { CTCP_VERSION_REPLY } from "./privateMessages";
export { guestNick, nextNickAttempt } from "./numericReplies";
export {
  type LineKind,
  type ChatLine,
  type Member,
  type ChatWindowKind,
  type Activity,
  type ChatWindow,
  type ListEntry,
  type ConnectionPhase,
  type ServerSupport,
  type SessionState,
  STATUS_ID,
  LIST_ID,
  MAX_LINES,
  MAX_LIST_ENTRIES,
  WANTED_CAPS,
  DEFAULT_SUPPORT,
  type Reduction,
  channelId,
  queryId,
  initialSession,
  isChannelName,
  findWindow,
  ensureWindow,
  activate,
  addLine,
  addActiveLine,
  addLineEverywhere,
} from "./windows";
export {
  rankOf,
  sortMembers,
  parseNamesEntry,
  displayPrefix,
  parseISupport,
  type ModeChange,
  parseModeChanges,
} from "./members";

function onMode(
  state: SessionState,
  message: IrcMessage,
  now: number,
): SessionState {
  const [target = "", modes = "", ...params] = message.params;
  const by = message.prefix?.nick ?? "";
  const time = messageTime(message, now);
  const text = [modes, ...params].join(" ");
  if (!isChannelName(target, state.support)) {
    // Our own user modes (+i, +w): tracked for the title, shown in Status.
    let userModes = state.userModes;
    let adding = true;
    for (const mode of modes) {
      if (mode === "+" || mode === "-") adding = mode === "+";
      else if (adding && !userModes.includes(mode)) userModes += mode;
      else if (!adding) userModes = userModes.replace(mode, "");
    }
    return addLine(
      { ...state, userModes },
      STATUS_ID,
      "mode",
      `* ${by} sets mode: ${text}`,
      time,
    );
  }
  const id = channelId(target);
  const changes = parseModeChanges(modes, params, state.support);
  const next = updateWindow(state, id, (window) =>
    applyChannelModes(window, changes, state.support),
  );
  return addLine(next, id, "mode", `* ${by} sets mode: ${text}`, time);
}

function onTopic(
  state: SessionState,
  message: IrcMessage,
  now: number,
): SessionState {
  const [channel = "", topic = ""] = message.params;
  const id = channelId(channel);
  const next = updateWindow(state, id, (window) => ({ ...window, topic }));
  return addLine(
    next,
    id,
    "topic",
    `* ${message.prefix?.nick ?? ""} changes topic to '${topic}'`,
    messageTime(message, now),
  );
}

function onCap(state: SessionState, message: IrcMessage): Reduction {
  const sub = (message.params[1] ?? "").toUpperCase();
  // `CAP * LS * :a b` continues; `CAP * LS :c d` is the last line.
  const more = message.params[2] === "*";
  const list = (message.params[more ? 3 : 2] ?? "")
    .split(" ")
    .filter((cap) => cap.length > 0)
    .map((cap) => cap.split("=")[0] as string);
  if (sub === "LS") {
    const offered = [...state.capsOffered, ...list];
    if (more) return { state: { ...state, capsOffered: offered }, send: [] };
    const wanted = WANTED_CAPS.filter((cap) => offered.includes(cap));
    return {
      state: { ...state, capsOffered: [] },
      send:
        wanted.length > 0 && state.phase === "registering"
          ? [line("CAP", "REQ", wanted.join(" "))]
          : state.phase === "registering"
            ? [line("CAP", "END")]
            : [],
    };
  }
  if (sub === "ACK" || sub === "NAK") {
    const caps =
      sub === "ACK"
        ? [
            ...new Set([
              ...state.caps,
              ...list.filter((c) => !c.startsWith("-")),
            ]),
          ]
        : state.caps;
    return {
      state: { ...state, caps },
      send: state.phase === "registering" ? [line("CAP", "END")] : [],
    };
  }
  return { state, send: [] };
}

/** Folds one server message into the session. `random` is only used to pick a Guest nick on a collision. */
export function receive(
  state: SessionState,
  message: IrcMessage,
  now: number,
  random: () => number,
): Reduction {
  const time = messageTime(message, now);
  switch (message.command) {
    case "PING":
      return { state, send: [line("PONG", ...message.params)] };
    case "PONG":
      return { state, send: [] };
    case "CAP":
      return onCap(state, message);
    case "PRIVMSG":
      return onPrivmsg(state, message, now, false);
    case "NOTICE":
      return onPrivmsg(state, message, now, true);
    case "JOIN":
      return { state: onJoin(state, message, now), send: [] };
    case "PART":
      return { state: onPart(state, message, now), send: [] };
    case "QUIT":
      return { state: onQuit(state, message, now), send: [] };
    case "NICK":
      return { state: onNick(state, message, now), send: [] };
    case "KICK":
      return { state: onKick(state, message, now), send: [] };
    case "MODE":
      return { state: onMode(state, message, now), send: [] };
    case "TOPIC":
      return { state: onTopic(state, message, now), send: [] };
    case "INVITE":
      return {
        state: addActiveLine(
          state,
          "invite",
          `* ${message.prefix?.nick ?? ""} invites you to join ${message.params[1] ?? ""}`,
          time,
        ),
        send: [],
      };
    case "AWAY":
      // away-notify: someone in a shared channel went away or came back; mIRC did not show these.
      return { state, send: [] };
    case "ERROR":
      return {
        state: addLine(
          state,
          STATUS_ID,
          "error",
          `* ${message.params[0] ?? "Closing link"}`,
          time,
        ),
        send: [],
      };
    default:
      if (/^\d{3}$/.test(message.command))
        return onNumeric(state, message, now, random);
      return { state, send: [] };
  }
}
