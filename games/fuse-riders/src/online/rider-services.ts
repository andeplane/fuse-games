import { friendRoomUrl } from "fuse-ui/social";
import { PORTAL_GAMES } from "fuse-ui/portal";
import { apiUrl } from "./endpoints.js";
import { createAccountPanel } from "./account-panel.js";
import { createFriendsPanel } from "./friends-panel.js";
import { isRiderAvatarId } from "../engine/avatar-id.js";
import { validRiderName } from "../engine/rider-name.js";
import { accountUsername, fetchUsername, remembersSignIn } from "./account.js";
import { type GameAudio, createGameAudio } from "../client/game-audio.js";
import { safeStorage } from "../client/safe-storage.js";
import { track } from "./analytics.js";

export const storage = safeStorage(() => localStorage);
// Storage only ever through `safeStorage`: Safari with "Block all cookies" throws on merely evaluating `localStorage`.
export const read = (key: string) => storage.getItem(key);

export const save = storage.setItem.bind(storage);
// One radio for the document's whole life. Entering a room from the landing page swaps the view in place rather than
// reloading (a page load costs the soundtrack: no browser will autoplay before the new page has been tapped), so a
// second createGameAudio would leave two <audio> elements playing the same track. Ctrl+A goes to whichever view is up.
let pageAudio: GameAudio | undefined, radioToggle: (() => void) | undefined;
// One wording for both views, since the same instance now serves whichever one is up: a room entered from the landing
// page would otherwise keep the label the landing page created it with.
// The friends dialog's SIGN IN hands off to the account button of whichever view is up, which owns the sign-in popup.
let openSignIn: (() => void) | undefined;

export const createPlayerAccountPanel = (
  friendButton?: (publicId: string) => HTMLElement,
) => {
  const panel = createAccountPanel({
    ...(friendButton ? { friendButton } : {}),
    historyUrl: (before) =>
      apiUrl(
        `/api/me/matches${before === undefined ? "" : `?before=${before}`}`,
      ),
    matchesUrl: (before) =>
      apiUrl(`/api/matches${before === undefined ? "" : `?before=${before}`}`),
    profileUrl: apiUrl("/api/me"),
    leaderboardUrl: apiUrl("/api/leaderboard"),
    activityApiUrl: apiUrl("/api/activity"),
    localName: () => read("fuse-riders-player-name"),
    fetch: (input, init) => fetch(input, init),
    track,
  });
  openSignIn = () => panel.button.click();
  return panel;
};
/** The friends panel with the page's endpoints; the name and head it reports are the ones this browser rides under. */
export const createPlayerFriendsPanel = (join: (code: string) => void) =>
  createFriendsPanel({
    fetch: (input, init) => fetch(input, init),
    apiUrl,
    storage,
    identity: () => {
      const name = accountUsername() ?? read("fuse-riders-player-name"),
        avatarId = read("fuse-riders-avatar");
      return {
        ...(validRiderName(name) ? { name } : {}),
        ...(isRiderAvatarId(avatarId) ? { avatarId } : {}),
      };
    },
    join: (code, gameId) => {
      if (gameId === "fuse-riders") join(code);
      else
        location.assign(
          friendRoomUrl(
            {
              base: import.meta.env.BASE_URL,
              pageUrl: location.href,
              games: PORTAL_GAMES,
            },
            code,
            gameId,
          ),
        );
    },
    signIn: () => openSignIn?.(),
    track,
  });

export const sharedAudio = (): GameAudio =>
  (pageAudio ??= createGameAudio("Game", {
    background: true,
    toggleRadio: () => radioToggle?.(),
  }));

export function setRadioToggle(next: () => void) {
  radioToggle = next;
}

export function openingName(seated: number): string {
  return (
    accountUsername() ??
    read("fuse-riders-player-name") ??
    "Rider " + (seated + 1)
  );
}

export function restoreAccountName(ready: (username: string) => void) {
  if (!remembersSignIn() || accountUsername()) return;
  void fetchUsername(apiUrl("/api/me"), (input, init) =>
    fetch(input, init),
  ).then((username) => {
    if (username) ready(username);
  });
}
