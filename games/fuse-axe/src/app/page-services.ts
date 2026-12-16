import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { type HeroKind } from "../engine/index.js";
import { axeGame } from "../online/game.js";
import { DEFAULT_HERO, isHero } from "../online/names.js";
import { keys, safeStore } from "./session.js";

export const GAME = axeGame.id;
const analytics = startGameAnalytics(GAME);
export const reportPlay = createPlayMetrics(analytics.track, () =>
  performance.now(),
);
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
export const query = new URLSearchParams(location.search);
export const app = document.querySelector<HTMLElement>("#app")!;
export const secret = () =>
  uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
/** A link within the game that keeps this page's `mute` flag. */
export const withFlags = (path: string) =>
  query.has("mute") ? `${path}${path.includes("?") ? "&" : "?"}mute` : path;
export const setText = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
/** The hero this browser picked last: what it joins with, never what the screen says a seat plays. */
export const storedHero = (): HeroKind => {
  const hero = store.getItem(names.hero);
  return isHero(hero) ? hero : DEFAULT_HERO;
};
