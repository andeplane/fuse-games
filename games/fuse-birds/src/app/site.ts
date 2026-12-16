import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { el } from "fuse-ui";
import { createAppPortal } from "fuse-ui/portal";
import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics } from "fuse-ui/play-metrics";
import { seatName } from "../online/game.js";
import { safeStore, storageKeys } from "./session.js";
import { BirdsAudio } from "./audio.js";

/** The landing guide, room settings and game menu use the same gestures and keys. */
export const BIRDS_GUIDE = {
  goal: "Be the last bird standing.",
  controls: [
    { keys: "Drag your bird back", action: "Aim, then release to fire" },
    {
      keys: "I / K · J / L",
      action: "Aim up or down, left or right. Hold Shift for bigger steps",
    },
    { keys: "Enter", action: "Fire" },
    { keys: "Escape", action: "Cancel the aim" },
    { keys: "Drag elsewhere", action: "Pan the map" },
    { keys: "Scroll · + / −", action: "Zoom" },
  ],
  touchControls: [
    { keys: "Drag your bird back", action: "Aim, then release to fire" },
    { keys: "Drag elsewhere", action: "Pan the map" },
    { keys: "Pinch", action: "Zoom" },
  ],
};
export const GAME = "fuse-birds",
  COLORS = ["#6df4ed", "#ff6ec7", "#bded76", "#ffb75e", "#b797ff"];
export const analytics = startGameAnalytics(GAME);
export const endpoints = createEndpoints(
  {
    basePath: `${import.meta.env.BASE_URL}${GAME.replaceAll("-", "")}/`,
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
  },
  location.origin,
);
export const app = document.querySelector<HTMLElement>("#app")!,
  store = safeStore(() => localStorage);
export const social = createGameSocial({
  gameId: GAME,
  base: import.meta.env.BASE_URL,
  apiOrigin: import.meta.env.VITE_API_ORIGIN,
  document,
  window,
  fetch: (input, init) => fetch(input, init),
  track: analytics.track,
});
export const playerName = () =>
  seatName(social.playerName(store.get(storageKeys.name)) ?? "");
export const secret = () =>
  uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
export const muted = new URLSearchParams(location.search).has("mute");
export const audio = new BirdsAudio(!muted);
export const masterSound = {
  enabled: () => audio.enabled,
  forcedMute: muted,
  setEnabled(on: boolean) {
    audio.enabled = on;
    audio.unlock();
  },
};
export function brand(): HTMLElement {
  const title = el("a", "", "birds-brand");
  title.href = endpoints.appUrl();
  title.append(el("span", "FUSE"), el("span", "BIRDS"));
  return title;
}
export function portal(): HTMLElement {
  return createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  }).element;
}
export function notice(text: string): HTMLElement {
  const p = el("p", text, "birds-notice");
  p.setAttribute("role", "status");
  return p;
}
