import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createPartyGame, partyGameSession } from "fuse-ui/party-game";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { killerFuseGame } from "../online/index.js";
import { createGameMetrics } from "./metrics.js";
import { keepFlags, keys, safeStore } from "./session.js";

/**
 * The Killer Fuse page's glue: it reads the query, builds the screens from fuse-ui components, wires the runtime to
 * the transport the way Fuse Riders does, and puts what `present` decides on the page. The decisions live in the
 * presenter, the controls, the arena driver, the reports, the metrics and the session modules, which are
 * unit-tested; this file only connects them to the browser.
 */
export const GAME = killerFuseGame.id;
export const assignment = partyGameSession(GAME);
export const party = createPartyGame(assignment);
const analytics = startGameAnalytics(GAME);
export const reportPlay = createPlayMetrics(analytics.track, () =>
  performance.now(),
);
export const reportGame = createGameMetrics(analytics.track);
export const endpoints = createEndpoints(
  {
    basePath: `${import.meta.env.BASE_URL}${GAME.replaceAll("-", "")}/`,
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
  },
  location.origin,
);
export const social = createGameSocial({
  gameId: GAME,
  base: import.meta.env.BASE_URL,
  apiOrigin: import.meta.env.VITE_API_ORIGIN,
  document,
  window,
  fetch: (input, init) => fetch(input, init),
  track: analytics.track,
});
export const store = safeStore(() => localStorage);
export const names = keys(GAME);
export const MUTED = `${GAME}-muted`;
/** The music and effects toggles beside the master one; `?mute` silences the page without writing either. */
export const MUSIC_ON = `${GAME}-music`;
export const EFFECTS_ON = `${GAME}-effects`;
export const ART_URL = `${import.meta.env.BASE_URL}${GAME}/art/`;
/** Optional music files and the manifest that says which of them are there; see `docs/MUSIC.md`. */
export const MUSIC_URL = `${import.meta.env.BASE_URL}${GAME}/audio/music/`;
export const query = new URLSearchParams(location.search);
export const secret = () =>
  uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
/** A link within the game, carrying this page's `mute` flag on; see `keepFlags`. */
export const withFlags = (path: string): string => keepFlags(query, path);
export const app = document.querySelector<HTMLElement>("#app")!;
