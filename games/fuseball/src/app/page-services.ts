import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createPartyGame, partyGameSession } from "fuse-ui/party-game";
import {
  bindAudioInput,
  browserAudioDependencies,
  createAudioControl,
  createGameAudio,
} from "fuse-ui/game-audio";
import { safeStorage } from "fuse-ui/safe-storage";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import {
  TEAM_MAP_IDS,
  isTeamMapId,
  isMapId,
  type MapId,
} from "../engine/index.js";
import { GAME_ID } from "../basics.js";
import { MAP_ORDER } from "./presenter.js";
import { keys, safeStore, seedFromText } from "./session.js";

/**
 * The page shares its settings, social session, metrics and audio between the landing screen and the room.
 * Entering solo replaces the query in place without recreating the page.
 */
export const GAME = GAME_ID;
export const assignment = partyGameSession(GAME);
export const party = createPartyGame(assignment);
export const analytics = startGameAnalytics(GAME);
export const reportPlay = createPlayMetrics(analytics.track, () =>
  performance.now(),
);
export const endpoints = createEndpoints(
  {
    basePath: `${import.meta.env.BASE_URL}${GAME}/`,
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
export const mapKey = `${GAME}-map`;
export const seedKey = `${GAME}-seed`;
export const sizeKey = `${GAME}-size`;
export let query = new URLSearchParams(location.search);
export const muted = query.has("mute");
/** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
export const drawAhead = query.get("lead") !== "off";
/** For latency measurements: `?probe` publishes where this device's rider was last drawn as `window.__fuseballProbe`. */
export const probe = query.has("probe");
/** One sound bus for the page: the mute and volumes are remembered across games, `?mute` keeps a preview silent. */
export const audio = createGameAudio(
  browserAudioDependencies(safeStorage(() => localStorage)),
  { forceMute: muted },
);
// Music is supplied by the shared header; this bus owns the game effects.
bindAudioInput(audio, document, window);
export const audioControl = createAudioControl(document, audio, {
  music: false,
});
export const app = document.querySelector<HTMLElement>("#app")!;
export const secret = () =>
  uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
/** For smokes and demos: `?autopilot` rides this device's rider with the bot's answers, through the same held controls. */
export const autopilot = query.has("autopilot");
/** A link within the game that keeps this page's developer flags (`mute`, `autopilot`, `lead`, `probe`). */
export const withFlags = (path: string) => {
  const kept = ["mute", "autopilot", "lead", "probe"]
    .filter((flag) => query.has(flag))
    .map((flag) => (query.get(flag) ? `${flag}=${query.get(flag)}` : flag));
  return kept.length
    ? `${path}${path.includes("?") ? "&" : "?"}${kept.join("&")}`
    : path;
};
export const setText = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
export const coarse = () => matchMedia("(pointer: coarse)").matches;
/** The arena this device last chose, for the room it creates or its solo match; `?map=` overrides it. */
export const chosenMap = (): MapId => {
  const asked = query.get("map"),
    saved = store.getItem(mapKey);
  const map = isMapId(asked) ? asked : isMapId(saved) ? saved : MAP_ORDER[0]!;
  // A link that asks for a team size and no team arena gets the first one.
  return /^[23]$/.test(query.get("size") ?? "") && !isTeamMapId(map)
    ? TEAM_MAP_IDS[0]
    : map;
};
/** Riders a side, as this device last chose: `?size=` overrides it, and the arena has the last word. */
export const chosenSize = (): number => {
  const asked = Number(query.get("size") ?? store.getItem(sizeKey) ?? 0),
    size = asked === 2 || asked === 3 ? asked : 1;
  return isTeamMapId(chosenMap()) ? Math.max(2, size) : 1;
};
export const chosenSeed = () =>
  seedFromText(query.get("seed")) ?? seedFromText(store.getItem(seedKey)) ?? 0;
export const rollSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!;
export function setQuery(value: URLSearchParams) {
  query = value;
}
