import { createAccountDialog } from "./account.js";
import type { createFriendsPanel } from "./social-friends.js";
import type { PanelOptions, Profile } from "./social.js";
import type * as account from "./browser-account.js";
import { el } from "./dom.js";
import {
  MAX_ACCOUNT_NAME,
  suggestAccountName,
  validAccountName,
} from "./account-name.js";
interface Player {
  playerId: string;
  name: string;
  matchPlacement: number;
  roundWins: number;
}
interface Match {
  id: string;
  endedAt: number;
  result: { players: Player[] };
  accounts?: Record<string, string>;
}
interface RankedPlayer {
  publicId?: string;
  name: string;
  elo: number;
  rank: number;
}
type Friends = ReturnType<typeof createFriendsPanel>;
type NodeFactory = ReturnType<typeof socialNodes>;
export function socialNodes(doc: Document) {
  const node = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text = "",
    cls = "",
  ) => el(tag, text, cls, doc);
  return node;
}
export function profileForGame(
  { options, auth, endpoints, localName }: PanelOptions,
  node: NodeFactory,
  gamePath: string,
  friends: Friends,
  defaultRating: () => number,
) {
  const { document: doc } = options;
  function players(match: Match): HTMLElement {
    const list = node("ol", "", "fui-social-results");
    for (const player of [...match.result.players].sort(
      (a, b) => a.matchPlacement - b.matchPlacement,
    )) {
      const row = node("li");
      row.append(
        node(
          "span",
          `#${player.matchPlacement} · ${player.name} · ${player.roundWins} round wins`,
        ),
      );
      const publicId = match.accounts?.[player.playerId];
      if (publicId) row.append(friends.friendButton(publicId));
      list.append(row);
    }
    return list;
  }
  return createAccountDialog<account.Account, Profile, Match, RankedPlayer>({
    ...(options.clock ? { refreshClock: options.clock } : {}),
    document: doc,
    auth,
    fetch: options.fetch,
    historyUrl: (before) =>
      endpoints.apiUrl(
        `${gamePath}/me/matches${before === undefined ? "" : `?before=${before}`}`,
      ),
    matchesUrl: (before) =>
      endpoints.apiUrl(
        `${gamePath}/matches${before === undefined ? "" : `?before=${before}`}`,
      ),
    profileUrl: endpoints.apiUrl(`${gamePath}/me`),
    leaderboardUrl: endpoints.apiUrl(`${gamePath}/leaderboard`),
    activityApiUrl: endpoints.apiUrl("/api/activity"),
    localName,
    track: options.track,
    names: {
      valid: validAccountName,
      suggest: suggestAccountName,
      max: MAX_ACCOUNT_NAME,
    },
    rating: (value) => value?.rating?.value ?? defaultRating(),
    avatar: () => node("span"),
    totals: ({ profile: value, matches }) => {
      const details = node("div");
      details.append(
        node(
          "p",
          `${Math.round(value?.rating?.value ?? defaultRating())} ELO · ${value?.rating?.games ?? 0} rated rounds`,
        ),
        node(
          "p",
          `${matches.length} recent matches. Open MATCHES to see results and add players as friends.`,
        ),
      );
      return details;
    },
    match: (entry, context) => {
      const row = node("li"),
        open = node(
          "button",
          `${new Date(entry.endedAt).toLocaleTimeString()} · ${entry.result.players.map((p) => p.name).join(", ")}`,
          "fui-button",
        );
      open.type = "button";
      open.onclick = context.open;
      row.append(open);
      return row;
    },
    matchDetail: players,
    leaderboard: (entries, handlers) => {
      const list = node("ol", "", "fui-social-results");
      for (const player of entries) {
        const row = node("li");
        const open = node("button", player.name, "fui-button");
        open.type = "button";
        open.onclick = () => {
          if (player.publicId)
            handlers.openPlayer(player.publicId, player.name);
        };
        open.disabled = !player.publicId;
        row.append(
          node("span", `#${player.rank} · `),
          open,
          node("span", ` · ${Math.round(player.elo)} ELO`),
        );
        if (player.publicId) row.append(friends.friendButton(player.publicId));
        list.append(row);
      }
      return list;
    },
    text: {
      title: "FUSE ACCOUNT",
      signedOutNote:
        "One Fuse account for every game: the same name, friends and sign-in. Match history and ratings belong to each game. Playing never needs an account.",
    },
  });
}
