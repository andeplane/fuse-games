import { createTopBar, createAppPortal, el, enterSolo } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { parseSave, fuseheadsGame } from "../game/index.js";
import { createSounds } from "./sound.js";
import { keys, safeStore } from "./session.js";

export const GAME = fuseheadsGame.id;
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
export let query = new URLSearchParams(location.search);
export const sound = createSounds(store, query.has("mute"), () => new Audio());
window.addEventListener("pagehide", () => sound.stop());
export const saveKey = "fuseheads-ruler-save-v1";
export function readSave() {
  try {
    return parseSave(JSON.parse(store.getItem(saveKey) ?? "null"));
  } catch {
    return undefined;
  }
}
export const link = (params: Record<string, string> = {}) => {
  const search = new URLSearchParams(params);
  if (query.has("mute")) search.set("mute", "");
  return endpoints.appUrl(search.size ? "?" + search.toString() : "");
};
export function packPicker() {
  const label = el("label", "Level pack ", "fuseheads-choice");
  const select = el("select");
  select.add(new Option("Original levels", "original"));
  select.add(new Option("Bonus levels", "bonus"));
  label.append(select);
  return { label, select };
}
export function header(
  extra: HTMLElement[] = [],
  onOpenChange?: (open: boolean) => void,
): HTMLElement {
  const bar = el("header", "", "fuseheads-top"),
    brand = el("a", "", "fuseheads-brand");
  brand.href = link();
  brand.textContent = "FUSEHEADS";
  // Every game opens the app portal top left; it lists the games that have a portal.json.
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  bar.append(portal.element, brand, social.element(), ...extra);
  return createTopBar({
    element: bar,
    gameId: GAME,
    onOpenChange,
    sound: sound.master,
  });
}

export function startSolo(params: Record<string, string>, play: () => void) {
  enterSolo(window, link(params), (options) => {
    query = options;
    play();
  });
}
