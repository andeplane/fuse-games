/** Nicklist ordering, server support, channel modes and membership changes. */
import { ircEquals, ircLower } from "./casemap";
import { type Member, type ChatWindow, type ServerSupport } from "./windows";
export function rankOf(prefixes: string, support: ServerSupport): number {
  const first = prefixes[0];
  if (first === undefined) return support.prefixSymbols.length;
  const index = support.prefixSymbols.indexOf(first);
  return index === -1 ? support.prefixSymbols.length : index;
}

/** mIRC's nicklist order: ops, halfops, voices, then everyone, each alphabetical. */
export function sortMembers(
  members: readonly Member[],
  support: ServerSupport,
): Member[] {
  return [...members].sort(
    (a, b) =>
      rankOf(a.prefixes, support) - rankOf(b.prefixes, support) ||
      ircLower(a.nick).localeCompare(ircLower(b.nick)),
  );
}

/** Splits `@+nick` (multi-prefix) or `nick!user@host` (userhost-in-names) into a member. */
export function parseNamesEntry(entry: string, support: ServerSupport): Member {
  let index = 0;
  while (
    index < entry.length &&
    support.prefixSymbols.includes(entry[index] as string)
  )
    index += 1;
  const prefixes = orderPrefixes(entry.slice(0, index), support);
  const rest = entry.slice(index);
  const bang = rest.indexOf("!");
  return bang === -1
    ? { nick: rest, prefixes }
    : { nick: rest.slice(0, bang), prefixes, userhost: rest.slice(bang + 1) };
}

function orderPrefixes(prefixes: string, support: ServerSupport): string {
  return [...new Set(prefixes)]
    .sort(
      (a, b) =>
        support.prefixSymbols.indexOf(a) - support.prefixSymbols.indexOf(b),
    )
    .join("");
}

/** Shown in front of a nick in the nicklist and in `<@nick>` lines: the highest prefix held. */
export function displayPrefix(member: Member): string {
  return member.prefixes.slice(0, 1);
}

export function setMembers(
  window: ChatWindow,
  members: Member[],
  support: ServerSupport,
) {
  return { ...window, members: sortMembers(members, support) };
}

export function withMember(
  window: ChatWindow,
  member: Member,
  support: ServerSupport,
): ChatWindow {
  const rest = window.members.filter((m) => !ircEquals(m.nick, member.nick));
  return setMembers(window, [...rest, member], support);
}

export function withoutMember(window: ChatWindow, nick: string): ChatWindow {
  return {
    ...window,
    members: window.members.filter((m) => !ircEquals(m.nick, nick)),
  };
}

export function parseISupport(
  support: ServerSupport,
  tokens: readonly string[],
): ServerSupport {
  let next = support;
  for (const token of tokens) {
    const eq = token.indexOf("=");
    const key = (eq === -1 ? token : token.slice(0, eq)).toUpperCase();
    const value = eq === -1 ? "" : token.slice(eq + 1);
    if (key === "PREFIX") {
      const match = /^\(([^)]*)\)(.*)$/.exec(value);
      if (match && match[1]?.length === match[2]?.length)
        next = {
          ...next,
          prefixModes: match[1] ?? "",
          prefixSymbols: match[2] ?? "",
        };
    } else if (key === "CHANTYPES" && value.length > 0)
      next = { ...next, chantypes: value };
    else if (key === "CHANMODES") {
      const [a = "", b = "", c = "", d = ""] = value.split(",");
      next = { ...next, chanmodes: [a, b, c, d] };
    } else if (key === "NETWORK" && value.length > 0)
      next = { ...next, network: value };
  }
  return next;
}

export type ModeChange = { adding: boolean; mode: string; param?: string };

/** Splits `+ov-k alice bob key` into one change per letter, giving each the parameter it takes. */
export function parseModeChanges(
  modes: string,
  params: readonly string[],
  support: ServerSupport,
): ModeChange[] {
  const changes: ModeChange[] = [];
  let adding = true;
  let next = 0;
  const [listModes, always, whenSet] = support.chanmodes;
  for (const mode of modes) {
    if (mode === "+" || mode === "-") {
      adding = mode === "+";
      continue;
    }
    const takesParam =
      support.prefixModes.includes(mode) ||
      listModes.includes(mode) ||
      always.includes(mode) ||
      (adding && whenSet.includes(mode));
    const change: ModeChange = { adding, mode };
    if (takesParam && next < params.length) change.param = params[next++];
    changes.push(change);
  }
  return changes;
}

export function applyChannelModes(
  window: ChatWindow,
  changes: readonly ModeChange[],
  support: ServerSupport,
): ChatWindow {
  let modes = window.modes;
  let members = [...window.members];
  for (const change of changes) {
    const prefixIndex = support.prefixModes.indexOf(change.mode);
    if (prefixIndex !== -1 && change.param !== undefined) {
      const symbol = support.prefixSymbols[prefixIndex] as string;
      const target = change.param;
      members = members.map((member) => {
        if (!ircEquals(member.nick, target)) return member;
        const without = member.prefixes.replace(symbol, "");
        return {
          ...member,
          prefixes: change.adding
            ? orderPrefixes(without + symbol, support)
            : without,
        };
      });
      continue;
    }
    // List modes (bans, exceptions) are not channel state worth showing in the title.
    if (support.chanmodes[0].includes(change.mode)) continue;
    modes = change.adding
      ? modes.includes(change.mode)
        ? modes
        : modes + change.mode
      : modes.replace(change.mode, "");
  }
  return { ...window, modes, members: sortMembers(members, support) };
}
