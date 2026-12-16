import { ircEquals, ircLower } from "./casemap";
import { stripFormatting } from "./format";
import {
  formatCtcp,
  parseCtcp,
  line,
  type IrcMessage,
  type Ctcp,
} from "./message";
import { displayPrefix } from "./members";
import {
  type SessionState,
  type Reduction,
  addActiveLine,
  addLine,
  messageTime,
  isChannelName,
  channelId,
  queryId,
  ensureWindow,
  findWindow,
  STATUS_ID,
} from "./windows";
function mentions({ text, nick }: { text: string; nick: string }): boolean {
  if (nick.length === 0) return false;
  const plain = ircLower(stripFormatting(text));
  const target = ircLower(nick);
  let from = 0;
  for (;;) {
    const at = plain.indexOf(target, from);
    if (at === -1) return false;
    const before = plain[at - 1];
    const after = plain[at + target.length];
    const boundary = (char: string | undefined) =>
      char === undefined || !/[a-z0-9{}|^_\-`]/.test(char);
    if (boundary(before) && boundary(after)) return true;
    from = at + 1;
  }
}

export const CTCP_VERSION_REPLY = "mIRC-style client for FuseOS (fusegames.ai)";

function ctcpReply({ command, args }: Ctcp, now: number): string | undefined {
  switch (command) {
    case "VERSION":
      return formatCtcp(command, CTCP_VERSION_REPLY);
    case "PING":
      return formatCtcp(command, args);
    case "TIME":
      return formatCtcp(command, new Date(now).toString());
    case "CLIENTINFO":
      return formatCtcp(command, "ACTION CLIENTINFO PING TIME VERSION");
    default:
      return undefined;
  }
}

function onCtcp(
  state: SessionState,
  ctcp: Ctcp,
  {
    from,
    time,
    toChannel,
    notice,
  }: { from: string; time: number; toChannel: boolean; notice: boolean },
  now: number,
): Reduction {
  if (notice)
    return {
      state: addActiveLine(
        state,
        "ctcp",
        `[${from} ${ctcp.command} reply]: ${ctcp.args}`,
        time,
      ),
      send: [],
    };
  const shown = addLine(
    state,
    STATUS_ID,
    "ctcp",
    `[${from} ${ctcp.command}]${ctcp.args ? ` ${ctcp.args}` : ""}`,
    time,
  );
  // Replies to a channel would make every connected client answer at once.
  const reply = ctcpReply(ctcp, now);
  return {
    state: shown,
    send: reply && !toChannel && from ? [line("NOTICE", from, reply)] : [],
  };
}

function onNotice(
  state: SessionState,
  details: {
    serverNotice: boolean;
    toChannel: boolean;
    from: string;
    target: string;
    text: string;
    time: number;
  },
): Reduction {
  const { serverNotice, toChannel, from, target, text, time } = details;
  if (state.phase !== "online" || serverNotice || target === "*")
    return {
      state: addLine(state, STATUS_ID, "notice", `-${from}- ${text}`, time),
      send: [],
    };
  const windowId = toChannel ? channelId(target) : state.activeId;
  return {
    state: addLine(
      state,
      windowId,
      "notice",
      toChannel ? `-${from}:${target}- ${text}` : `-${from}- ${text}`,
      time,
    ),
    send: [],
  };
}
export function onPrivmsg(
  state: SessionState,
  message: IrcMessage,
  now: number,
  notice: boolean,
): Reduction {
  const [target = "", text = ""] = message.params;
  const from = message.prefix?.nick ?? "";
  const time = messageTime(message, now);
  const ctcp = parseCtcp(text);
  const toChannel = isChannelName(target, state.support);
  const serverNotice = !message.prefix?.user && !message.prefix?.host;

  if (ctcp && ctcp.command !== "ACTION")
    return onCtcp(state, ctcp, { from, time, toChannel, notice }, now);

  if (notice)
    return onNotice(state, {
      serverNotice,
      toChannel,
      from,
      target,
      text,
      time,
    });

  const body = ctcp ? ctcp.args : text;
  let next = state;
  let windowId: string;
  if (toChannel) windowId = channelId(target);
  else {
    // A private message opens (or reuses) a query window named after the sender.
    next = ensureWindow(next, "query", from);
    windowId = queryId(from);
  }
  const window = findWindow(next, windowId);
  const member = window?.members.find((m) => ircEquals(m.nick, from));
  const shownNick = `${member ? displayPrefix(member) : ""}${from}`;
  const highlight = !toChannel || mentions({ text: body, nick: state.nick });
  return {
    state: addLine(
      next,
      windowId,
      ctcp ? "action" : "text",
      ctcp ? `* ${from} ${body}` : `<${shownNick}> ${body}`,
      time,
      highlight,
    ),
    send: [],
  };
}
