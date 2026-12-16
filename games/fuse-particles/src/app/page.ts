import {
  createTopBar,
  createAppPortal,
  createLandingCard,
  el,
  enterSolo,
} from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createEndpoints, createRoom, validRoomCode } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { fuseParticlesGame } from "../game/index.js";
import { keys, roomFailure, safeStore } from "./session.js";

export const GAME = fuseParticlesGame.id;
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
export function header(extra: HTMLElement[] = []): HTMLElement {
  const bar = el("header", "", "fuseParticles-top"),
    brand = el("a", "", "fuseParticles-brand");
  brand.href = endpoints.appUrl();
  brand.append(el("span", "FUSEPARTICLES"));
  // Every game opens the app portal top left; it lists the games that have a portal.json.
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  bar.append(portal.element, brand, social.element(), ...extra);
  return createTopBar({ element: bar, gameId: GAME });
}

export function landing(play: () => void): void {
  const card = createLandingCard({
    howToPlay: {
      goal: GOAL,
      controls: CONTROLS,
      touchControls: TOUCH_CONTROLS,
    },
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSEPARTICLES",
    tagline:
      "Upgrade your swarm, capture territory and outlast every rival core.",
    soloText: "PLAY SOLO VS BOTS",
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      location.href = endpoints.appUrl(`?room=${room.code}`);
    },
    onSolo: () => {
      enterSolo(window, endpoints.appUrl("?solo=1"), play);
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = endpoints.appUrl(`?room=${code}`);
    },
  });
  const back = el("a", "All games", "fuseParticles-back");
  back.href = import.meta.env.BASE_URL;
  app.replaceChildren(header([back]), card.element);
}

export const GOAL =
  "Particles spawn automatically. Earn gold from kills and territory, then spend it on upgrades and towers. The last core standing wins.";
export const CONTROLS = [
  {
    keys: "Q / W / E / A / S",
    action: "Open Build, Research, Upgrades, Abilities or Towers",
  },
  { keys: "1–8", action: "Use a numbered command in the open panel" },
  {
    keys: "Click",
    action: "Select a tower site on the map or in the site picker",
  },
];
export const TOUCH_CONTROLS = [
  { keys: "Tap a category", action: "Open its commands" },
  { keys: "Tap a site", action: "Choose where to build or upgrade a tower" },
];
export const query = new URLSearchParams(location.search);
