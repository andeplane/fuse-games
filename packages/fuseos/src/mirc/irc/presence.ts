/** Channel joins, departures, kicks, and nick changes across windows. */
import { ircEquals } from "./casemap";
import type { IrcMessage } from "./message";
import {
  type Member,
  type SessionState,
  channelId,
  queryId,
  ensureWindow,
  activate,
  addLine,
  updateWindow,
  messageTime,
} from "./windows";
import { setMembers, withMember, withoutMember } from "./members";

function userhostOf(message: IrcMessage): string {
  const prefix = message.prefix;
  if (!prefix?.user && !prefix?.host) return "";
  return `${prefix.user ?? "*"}@${prefix.host ?? "*"}`;
}

export function onJoin(
  state: SessionState,
  message: IrcMessage,
  now: number,
): SessionState {
  const channel = message.params[0] ?? "";
  const nick = message.prefix?.nick ?? "";
  const time = messageTime(message, now);
  const id = channelId(channel);
  if (ircEquals(nick, state.nick)) {
    let next = ensureWindow(state, "channel", channel);
    next = updateWindow(next, id, (window) => ({
      ...window,
      name: channel,
      joined: true,
      members: [],
      topic: "",
      modes: "",
    }));
    next = activate(next, id);
    return addLine(next, id, "join", `* Now talking in ${channel}`, time);
  }
  const userhost = userhostOf(message);
  const member: Member = userhost
    ? { nick, prefixes: "", userhost }
    : { nick, prefixes: "" };
  const next = updateWindow(state, id, (window) =>
    withMember(window, member, state.support),
  );
  return addLine(
    next,
    id,
    "join",
    `* ${nick}${userhost ? ` (${userhost})` : ""} has joined ${channel}`,
    time,
  );
}

export function onPart(
  state: SessionState,
  message: IrcMessage,
  now: number,
): SessionState {
  const [channel = "", reason] = message.params;
  const nick = message.prefix?.nick ?? "";
  const id = channelId(channel);
  const time = messageTime(message, now);
  const userhost = userhostOf(message);
  if (ircEquals(nick, state.nick)) {
    const next = updateWindow(state, id, (window) => ({
      ...window,
      joined: false,
      members: [],
    }));
    return addLine(next, id, "part", `* You have left ${channel}`, time);
  }
  const next = updateWindow(state, id, (window) => withoutMember(window, nick));
  return addLine(
    next,
    id,
    "part",
    `* ${nick}${userhost ? ` (${userhost})` : ""} has left ${channel}${reason ? ` (${reason})` : ""}`,
    time,
  );
}

export function onQuit(
  state: SessionState,
  message: IrcMessage,
  now: number,
): SessionState {
  const nick = message.prefix?.nick ?? "";
  const reason = message.params[0] ?? "";
  const time = messageTime(message, now);
  const userhost = userhostOf(message);
  let next = state;
  for (const window of state.windows) {
    const present =
      (window.kind === "channel" &&
        window.members.some((m) => ircEquals(m.nick, nick))) ||
      (window.kind === "query" && ircEquals(window.name, nick));
    if (!present) continue;
    if (window.kind === "channel")
      next = updateWindow(next, window.id, (w) => withoutMember(w, nick));
    next = addLine(
      next,
      window.id,
      "quit",
      `* ${nick}${userhost ? ` (${userhost})` : ""} has quit IRC (${reason})`,
      time,
    );
  }
  return next;
}

export function onNick(
  state: SessionState,
  message: IrcMessage,
  now: number,
): SessionState {
  const oldNick = message.prefix?.nick ?? "";
  const newNick = message.params[0] ?? "";
  const time = messageTime(message, now);
  const self = ircEquals(oldNick, state.nick);
  let next: SessionState = self ? { ...state, nick: newNick } : state;
  for (const window of state.windows) {
    if (window.kind === "list") continue;
    const inChannel =
      window.kind === "channel" &&
      window.members.some((m) => ircEquals(m.nick, oldNick));
    const isQuery = window.kind === "query" && ircEquals(window.name, oldNick);
    if (!self && !inChannel && !isQuery) continue;
    if (inChannel)
      next = updateWindow(next, window.id, (w) =>
        setMembers(
          w,
          w.members.map((m) =>
            ircEquals(m.nick, oldNick) ? { ...m, nick: newNick } : m,
          ),
          state.support,
        ),
      );
    if (isQuery) {
      const newId = queryId(newNick);
      next = {
        ...updateWindow(next, window.id, (w) => ({
          ...w,
          id: newId,
          name: newNick,
        })),
        activeId: next.activeId === window.id ? newId : next.activeId,
      };
    }
    next = addLine(
      next,
      isQuery ? queryId(newNick) : window.id,
      "nick",
      self
        ? `* Your nick is now ${newNick}`
        : `* ${oldNick} is now known as ${newNick}`,
      time,
    );
  }
  return next;
}

export function onKick(
  state: SessionState,
  message: IrcMessage,
  now: number,
): SessionState {
  const [channel = "", victim = "", reason = ""] = message.params;
  const by = message.prefix?.nick ?? "";
  const id = channelId(channel);
  const time = messageTime(message, now);
  if (ircEquals(victim, state.nick)) {
    const next = updateWindow(state, id, (window) => ({
      ...window,
      joined: false,
      members: [],
    }));
    return addLine(
      next,
      id,
      "kick",
      `* You were kicked from ${channel} by ${by} (${reason})`,
      time,
    );
  }
  const next = updateWindow(state, id, (window) =>
    withoutMember(window, victim),
  );
  return addLine(
    next,
    id,
    "kick",
    `* ${victim} was kicked by ${by} (${reason})`,
    time,
  );
}
