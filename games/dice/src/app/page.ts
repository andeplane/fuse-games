import { createTopBar } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { createAppPortal, el } from "fuse-ui";
import { diceGame } from "../game/index.js";
import { keys, safeStore } from "fuse-ui/room-session";

const GAME = diceGame.id;
const analytics = startGameAnalytics(GAME);
const reportPlay = createPlayMetrics(analytics.track, () => performance.now());
const endpoints = createEndpoints(
  {
    basePath: `${import.meta.env.BASE_URL}${GAME.replaceAll("-", "")}/`,
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
  },
  location.origin,
);
const social = createGameSocial({
  gameId: GAME,
  base: import.meta.env.BASE_URL,
  apiOrigin: import.meta.env.VITE_API_ORIGIN,
  document,
  window,
  fetch: (input, init) => fetch(input, init),
  track: analytics.track,
});
const store = safeStore(() => localStorage);
const names = keys(GAME);
const secret = () => uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
const COLORS = ["#16e7ff", "#ff2e9d", "#b6ff4d", "#ffe46b", "#a78bfa"];
const app = document.querySelector<HTMLElement>("#app")!;
const CONTROLS = [
  { keys: "Space / R", action: "Roll the die" },
  { keys: "H / Enter", action: "Hold to bank your turn total" },
];
const TOUCH_CONTROLS = [
  { keys: "ROLL", action: "Roll the die" },
  { keys: "HOLD", action: "Bank your turn total" },
];
const GOAL =
  "Roll to build your total; a 1 loses it. Hold to bank points. First to 50 wins the round.";

function header(extra: HTMLElement[] = []): HTMLElement {
  const bar = el("header", "", "dice-top"),
    brand = el("a", "", "dice-brand");
  brand.href = endpoints.appUrl();
  brand.append(el("span", "PIG"), el("small", "A FUSE GAME"));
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

export {
  GAME,
  reportPlay,
  endpoints,
  social,
  store,
  names,
  secret,
  COLORS,
  app,
  CONTROLS,
  TOUCH_CONTROLS,
  GOAL,
  header,
};
