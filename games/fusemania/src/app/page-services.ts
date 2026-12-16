import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import {
  bindAudioInput,
  browserAudioDependencies,
  createAudioControl,
  createGameAudio,
} from "fuse-ui/game-audio";
import { safeStorage } from "fuse-ui/safe-storage";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { RULES } from "../engine/index.js";
import { GAME_ID } from "../basics.js";
import { createSfx } from "./audio.js";
import { loadPrefs, savePrefs, type Prefs } from "./prefs.js";
import { keys, safeStore } from "./session.js";
import { createSongStore } from "./song-cache.js";

export const GAME = GAME_ID;
export const BASE = import.meta.env.BASE_URL;
export const analytics = startGameAnalytics(GAME);
export const reportPlay = createPlayMetrics(analytics.track, () =>
  performance.now(),
);
export const endpoints = createEndpoints(
  { basePath: `${BASE}${GAME}/`, apiOrigin: import.meta.env.VITE_API_ORIGIN },
  location.origin,
);
const scoresUrl = (path = "") =>
  endpoints.apiUrl(`/api/games/fusemania/song-scores${path}`);
export async function scoreRequest(
  path: string,
  token?: string,
  body?: unknown,
): Promise<unknown> {
  const response = await fetch(scoresUrl(path), {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const value = await response.json();
  if (!response.ok)
    throw new Error(
      typeof value?.error === "string"
        ? value.error
        : "Song scores are unavailable",
    );
  return value;
}
export const social = createGameSocial({
  gameId: GAME,
  base: BASE,
  apiOrigin: import.meta.env.VITE_API_ORIGIN,
  document,
  window,
  fetch: (input, init) => fetch(input, init),
  track: analytics.track,
});
export const store = safeStore(() => localStorage);
export const names = keys(GAME);
export const muted = new URLSearchParams(location.search).has("mute");
/** `?debugtiming`: the timing panel beside a game, and the Timing screen's details open. */
export const debugTiming = new URLSearchParams(location.search).has(
  "debugtiming",
);
/** `?audioclock=reported`: read the song position from the stepped audio clock, to compare with the clock pair. */
export const pairedClock =
  new URLSearchParams(location.search).get("audioclock") !== "reported";
export const app = document.querySelector<HTMLElement>("#app")!;
/** The songs' files stay in the browser between visits, so a song is downloaded once. */
export const songStore = createSongStore({
  caches: typeof caches === "undefined" ? undefined : caches,
  fetch: (url) => fetch(url),
  prefix: "fusemania-songs-",
  version: RULES,
  absolute: (url) => new URL(url, location.href).href,
});
/** One sound bus for the page: the header's button, `M` and the remembered volumes are the shared module's. */
export const audio = createGameAudio(
  {
    ...browserAudioDependencies(safeStorage(() => localStorage)),
    fetchAudio: (url) => songStore.fetch(url),
  },
  { forceMute: muted },
);
bindAudioInput(audio, document, window);
export const audioControl = createAudioControl(document, audio);
export const sfx = createSfx(audio);
export let prefs: Prefs = loadPrefs(store);
export const secret = () =>
  uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
/** A link within the game that keeps this page's developer flags. */
export const withFlags = (path: string) => {
  let out = path;
  for (const flag of [muted ? "mute" : "", debugTiming ? "debugtiming" : ""])
    if (flag) out = `${out}${out.includes("?") ? "&" : "?"}${flag}`;
  return out;
};
export const setText = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
export const coarse = () => matchMedia("(pointer: coarse)").matches;
/** Keys the song select leaves alone: Tab is the browser's, and M is the shared mute. */
export const PAGE_KEYS: ReadonlySet<string> = new Set(["Tab", "KeyM"]);

export function updatePrefs(next: Prefs) {
  prefs = next;
  savePrefs(store, next);
}

export function modifierHeld(event: KeyboardEvent) {
  return event.metaKey || event.ctrlKey || event.altKey;
}
