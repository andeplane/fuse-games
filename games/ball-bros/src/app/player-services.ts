import { createGameSocial } from "fuse-ui/social";
import { createPlayMetrics, startGameAnalytics } from "fuse-ui/play-metrics";
import { createEndpoints } from "fuse-network-fe";
import { safeStore, NAME_KEY } from "./session.js";

export function createPlayerServices() {
  const analytics = startGameAnalytics("ball-bros");
  const observePlay = createPlayMetrics(analytics.track, () =>
    performance.now(),
  );
  const endpoints = createEndpoints(
    {
      basePath: `${import.meta.env.BASE_URL}ballbros/`,
      apiOrigin: import.meta.env.VITE_API_ORIGIN,
    },
    location.origin,
  );
  const store = safeStore(() => localStorage);
  const social = createGameSocial({
    gameId: "ball-bros",
    base: import.meta.env.BASE_URL,
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
    document,
    window,
    fetch: (input, init) => fetch(input, init),
    track: analytics.track,
  });
  const playerStore = {
    getItem: (key: string) =>
      key === NAME_KEY
        ? (social.playerName(store.getItem(key)) ?? null)
        : store.getItem(key),
    setItem: (key: string, value: string) => store.setItem(key, value),
  };
  return { endpoints, store, social, playerStore, observePlay };
}
export type PlayerServices = ReturnType<typeof createPlayerServices>;
