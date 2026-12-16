import { createGameSocial } from "fuse-ui/social";
import { createPartyGame, partyGameSession } from "fuse-ui/party-game";
import { createPlayMetrics, startGameAnalytics } from "fuse-ui/play-metrics";
import {
  bindAudioInput,
  browserAudioDependencies,
  createAudioControl,
  createGameAudio,
} from "fuse-ui/game-audio";
import { safeStorage } from "fuse-ui/safe-storage";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { button, el } from "fuse-ui";
import { GAME_ID } from "../basics.js";
import { type Settings } from "../online/game.js";
import { LOOKS, lookFrom, parseLook, type LookId } from "../render/looks.js";
import { keys, safeStore, settingsFrom, settingsToSave } from "./session.js";

/**
 * The Fuse Surge page's glue: it reads the query, builds the screens from fuse-ui components, wires the runtime to
 * the transport, draws every animation frame and turns keys, touches and gamepads into held control bits. The
 * decisions live in the presenter, the renderer and the engine; nothing here changes the match.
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
const settingsKey = `${GAME}-settings`;
const lookKey = `${GAME}-look`;
export const query = new URLSearchParams(location.search);
export const muted = query.has("mute");
/** One sound bus for the page: the mute and volumes are remembered across games, `?mute` keeps a preview silent. */
export const audio = createGameAudio(
  browserAudioDependencies(safeStorage(() => localStorage)),
  { forceMute: muted },
);
bindAudioInput(audio, document, window);
export const audioControl = createAudioControl(document, audio);
export const app = document.querySelector<HTMLElement>("#app")!;
export const secret = () =>
  uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
/** For smokes and demos: `?autopilot` plays this device's rider with the bot's answers, through the same held controls. */
export const autopilot = query.has("autopilot");
/** `?lead=local` draws this device's own rider with the keys held right now instead of the ones last logged. */
export const localLead = query.get("lead") === "local";
/** `?debug` puts the room's view and a settings setter on `window.fuseSurge`, for tuning a match by hand. */
export const debug = query.has("debug");
/**
 * The look this device draws a match in: its own and cosmetic, remembered by the browser, never the room's. A link's
 * `look=` picks one and is remembered like a choice from the menu.
 */
export let look: LookId = lookFrom(location.search, store.getItem(lookKey));
if (parseLook(query.get("look"))) store.setItem(lookKey, look);
const lookWatchers = new Set<(id: LookId) => void>();
/** Subscribe to device-local look changes for this screen's lifetime. */
export function watchLook(onChange: (id: LookId) => void): () => void {
  lookWatchers.add(onChange);
  return () => {
    lookWatchers.delete(onChange);
  };
}
/** Shows a look everywhere on the page. A choice is remembered; a look forced by a failure is not. */
export function setLook(id: LookId, remember = true): void {
  look = id;
  if (remember) store.setItem(lookKey, id);
  for (const watcher of lookWatchers) watcher(id);
}
/** The looks as a row of small buttons, lit on the one in use. */
export function createLookPicker(): HTMLElement {
  const line = el("div", "", "fs-setting fs-look-row"),
    group = el("div", "", "fs-levels");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "LOOK");
  const buttons = LOOKS.map((each) => {
    const node = button(each.title, "fs-level");
    node.dataset.look = each.id;
    node.title = each.blurb;
    node.onclick = () => setLook(each.id);
    group.append(node);
    return node;
  });
  const show = (id: LookId) =>
    buttons.forEach((node, index) =>
      node.setAttribute("aria-pressed", String(LOOKS[index]!.id === id)),
    );
  show(look);
  watchLook(show);
  line.append(el("span", "LOOK"), group);
  return line;
}
/** The demo behind the menus, in the look in use. */
export async function attractIn(host: HTMLElement) {
  const made = (await import("./attract.js")).createAttract(host, look);
  const releaseLook = watchLook(made.setLook);
  return {
    ...made,
    dispose() {
      releaseLook();
      made.dispose();
    },
  };
}
/** A link within the game that keeps this page's developer flags. */
export const withFlags = (path: string) => {
  const kept = ["mute", "autopilot", "debug"].filter((flag) => query.has(flag));
  const lead = localLead ? ["lead=local"] : [];
  const all = [...kept, ...lead];
  return all.length
    ? `${path}${path.includes("?") ? "&" : "?"}${all.join("&")}`
    : path;
};
export const setText = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
export const coarse = () => matchMedia("(pointer: coarse)").matches;
/** A phone may buzz once its player has touched the page; a browser refuses (and complains) before that. */
export const canBuzz = () =>
  coarse() && navigator.userActivation?.hasBeenActive === true;

/** The settings this browser last chose, with anything the link asks for on top. */
export const chosenSettings = (): Settings =>
  settingsFrom(location.search, store.getItem(settingsKey));
export const remember = (settings: Settings) =>
  store.setItem(settingsKey, settingsToSave(settings));
