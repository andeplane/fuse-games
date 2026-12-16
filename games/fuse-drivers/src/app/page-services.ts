import {
  bindAudioInput,
  browserAudioDependencies,
  createAudioControl,
  createGameAudio,
} from "fuse-ui/game-audio";
import { createGameSocial } from "fuse-ui/social";
import { createPartyGame, partyGameSession } from "fuse-ui/party-game";
import { createPlayMetrics, startGameAnalytics } from "fuse-ui/play-metrics";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { fuseDriversGame } from "../game/index.js";
import { readStadiumTheme } from "./arena/theme.js";
import { keys, safeStore } from "fuse-ui/room-session";

/**
 * The page's glue: it reads the query, builds the screens from fuse-ui, wires the runtime to the transport,
 * and hands every animation frame to the arena. The decisions live in the presenter, the reports and the
 * session modules, which are unit-tested; this file only puts their answers on the page.
 */
export const GAME = fuseDriversGame.id;
export const assignment = partyGameSession(GAME);
export const party = createPartyGame(assignment);
export const query = new URLSearchParams(location.search);
/** `?lead=off` draws the old way, between the two newest folded races, to compare the feel against. */
export const drawAhead = query.get("lead") !== "off",
  /** `?probe` publishes the heading this device's truck was last drawn at, for `scripts/lead-press-latency.ts`. */
  probe = query.has("probe");
const analytics = startGameAnalytics(GAME);
export const observePlay = createPlayMetrics(analytics.track, () =>
  performance.now(),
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
export const endpoints = createEndpoints(
  {
    basePath: `${import.meta.env.BASE_URL}${GAME.replaceAll("-", "")}/`,
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
  },
  location.origin,
);
export const store = safeStore(() => localStorage);
const previewTheme = query.get("theme");
export let stadiumTheme =
  previewTheme === "classic" || previewTheme === "fuse"
    ? previewTheme
    : readStadiumTheme(store);
export const audio = createGameAudio(browserAudioDependencies(store), {
  forceMute: query.has("mute"),
});
export const audioControl = createAudioControl(document, audio, {
  music: false,
});
export const unbindAudio = bindAudioInput(audio, document, window);
audio.setHidden(document.hidden);
export function gameLink(search = "") {
  const url = new URL(endpoints.appUrl(search));
  if (audio.forcedMute) url.searchParams.set("mute", "");
  return url.href;
}
export const names = keys(GAME);
export const secret = () =>
  uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
export const app = document.querySelector<HTMLElement>("#app")!;
/** The truck sprites' colours by grid slot (`TRUCK_COLORS` in the arena), as the page can paint them. */
const TRUCK_HEX = ["#10e0f0", "#f050a0", "#a0f020", "#f09020", "#b050f0"];
export const truckColor = (truck: number): string =>
  TRUCK_HEX[truck % TRUCK_HEX.length] ?? "#ffffff";
export function chooseTheme(theme: typeof stadiumTheme) {
  stadiumTheme = theme;
}
