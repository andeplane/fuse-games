import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { fuseLaneGame } from "../game/index.js";
import { createArt, siteBase, type ArtImage } from "./art.js";
import { keys, safeStore } from "./session.js";

/**
 * The Fusetown page (game id `fuse-lane`): the menu, a match on this device (solo or pass-and-play, driven by `LocalRuntime`) and, by
 * an online room on the shared netcode. The decisions live in the presenter, the menu's pure
 * helpers, the local match and the board's geometry; this file wires them to the page.
 */
export const GAME = fuseLaneGame.id;
const analytics = startGameAnalytics(GAME);
export const reportPlay = createPlayMetrics(analytics.track, () =>
  performance.now(),
);
/** The site root, also under a relative base (a static preview copied to any folder). */
export const BASE = siteBase(import.meta.env.BASE_URL, import.meta.url);
export const endpoints = createEndpoints(
  {
    basePath: `${BASE}${GAME.replaceAll("-", "")}/`,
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
/** `?debug-roads`: draw the street graph and the tap outlines over the map. */
export const screenOptions = {
  debugRoads: new URLSearchParams(location.search).has("debug-roads"),
};
export const names = keys(GAME);
export const reports: { snapshot: (() => string | undefined) | undefined } = {
  snapshot: undefined,
};

export const secret = () =>
  uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
export const art = createArt(BASE, () => new Image() as unknown as ArtImage);
export const app = document.querySelector<HTMLElement>("#app")!;
export const localDeps = {
  now: () => performance.now(),
  every: (callback: () => void, ms: number) => {
    const handle = setInterval(callback, ms);
    return () => clearInterval(handle);
  },
  store,
};
