import { createGameSocial } from "fuse-ui/social";
import { partyGameSession } from "fuse-ui/party-game";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import * as net from "fuse-network-fe";
import { bombersGame } from "../online/game.js";
import { carry, keys } from "./session.js";

export const GAME = bombersGame.id;
export const assignment = partyGameSession(GAME);
export const analytics = startGameAnalytics(GAME);
export const reportPlay = createPlayMetrics(analytics.track, () =>
  performance.now(),
);
export const endpoints = net.createEndpoints(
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
export const names = keys(GAME);
export const flags = new URLSearchParams(location.search);
/** A page of this game, keeping `?mute` and `?calm`. */
export const link = (query = "") => {
  const search = carry(location.search, query);
  return endpoints.appUrl(search && `?${search}`);
};
export const go = (query = "") => location.assign(link(query));
