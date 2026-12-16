import { createGameSocial } from "fuse-ui/social";
import { createPartyGame, partyGameSession } from "fuse-ui/party-game";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { freightGame } from "../online/game.js";
import type { MakeSurface } from "../render/sprites.js";
import {
  createAudio,
  loadPrefs,
  mutedByQuery,
  type GameAudio,
} from "./audio.js";
import { keys, safeStore } from "fuse-ui/room-session";

export const controllerGuide = {
  controls: [
    { keys: "A / ←", action: "Hold to steer left relative to your train" },
    { keys: "D / →", action: "Hold to steer right" },
    {
      keys: "RELEASE BOTH",
      action: "Your train drives straight on its own",
    },
  ],
  touchControls: [
    {
      keys: "◀ LEFT / RIGHT ▶",
      action: "Hold to steer relative to your train",
    },
    {
      keys: "RELEASE BOTH",
      action: "Your train drives straight on its own",
    },
  ],
  goal: "Collect loose wagons, steal rivals' tails, and drive into a DELIVER dock to bank them. Deliver the most before the whistle.",
} as const;

/**
 * The page's glue: it reads the query, builds the screens from fuse-ui components and its own HUD, wires the runtime
 * to the transport, draws every animation frame from the runtime's frame timing and turns keys and touches into held
 * steering bits. The decisions live in the presenter, the renderer and the engine.
 */
export const GAME = freightGame.id;
export const assignment = partyGameSession(GAME);
export const party = createPartyGame(assignment);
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
export const muted = mutedByQuery(location.search);
export const autopilot = query.has("autopilot");
/** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
export const drawAhead = query.get("lead") !== "off";
/** `?probe` publishes where this device's train was last drawn, for the press-to-picture measurement. */
export const probe = query.has("probe");
export const app = document.querySelector<HTMLElement>("#app")!;
export const secret = () =>
  uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
/** A link within the game that keeps this page's developer flags: `mute`, `autopilot`, `lead` and `probe`. */
const DEV_FLAGS = ["mute", "autopilot", "lead", "probe"] as const;
export const withFlags = (path: string) => {
  const kept = DEV_FLAGS.filter((flag) => query.has(flag)).map((flag) =>
    query.get(flag) ? `${flag}=${encodeURIComponent(query.get(flag)!)}` : flag,
  );
  return kept.length
    ? `${path}${path.includes("?") ? "&" : "?"}${kept.join("&")}`
    : path;
};
export const setText = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
export const coarse = () => matchMedia("(pointer: coarse)").matches;
const touchFirst = () =>
  matchMedia("(hover: none) and (pointer: coarse)").matches;
export const reducedMotion = matchMedia(
  "(prefers-reduced-motion: reduce)",
).matches;
export const make: MakeSurface = (width, height) => {
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  return surface;
};

// ---- sound ----
export const audio: GameAudio = createAudio(
  muted,
  loadPrefs(store, touchFirst()),
);
// iOS counts a touch's end, a click or a key as the gesture that may start sound, not a touch's pointerdown.
for (const type of [
  "pointerdown",
  "pointerup",
  "touchend",
  "click",
  "keydown",
] as const)
  document.addEventListener(type, () => audio.resume(), { passive: true });

/** Whether an element is on screen now, so an animation off it can skip its frame. */
export function onScreen(element: Element): () => boolean {
  let visible = true;
  if (typeof IntersectionObserver !== "undefined")
    new IntersectionObserver((entries) => {
      for (const entry of entries) visible = entry.isIntersecting;
    }).observe(element);
  return () => visible && element.isConnected;
}
