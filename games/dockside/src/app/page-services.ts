import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { docksideGame } from "../game/index.js";
import { keys, safeStore } from "fuse-ui/room-session";

export const GAME = docksideGame.id;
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
export const secret = () =>
  uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
export const app = document.querySelector<HTMLElement>("#app")!;
export const GOAL =
  "Escort a drone through the opposing gate. Touch a turret to claim it, or tap Action near a neutral turret. Turrets earn extra credits. Tap Action on your factory’s north or south pad to spend 6 credits and launch on that lane. Both forms carry three weapons. The walker can jump and cross the catwalk. Travel form moves faster.";
export function localUrl(query = "") {
  const url = new URL(endpoints.appUrl(query), location.href);
  if (new URLSearchParams(location.search).has("mute"))
    url.searchParams.set("mute", "");
  return url.href;
}
