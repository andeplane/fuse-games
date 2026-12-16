import { createAppPortal, createTopBar, el } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { createPlayMetrics, startGameAnalytics } from "fuse-ui/play-metrics";
import { createEndpoints } from "fuse-network-fe";
import {
  DEFAULT_SETTINGS,
  createWorld,
  stepWorld,
  OUTER_MS,
} from "../engine/index.js";
import { fuseroGame } from "../online/game.js";
import { keys, safeStore } from "fuse-ui/room-session";
import { createArena } from "./arena.js";
import { keyboardBindings, keyboardPreset } from "./controls.js";
import { createFuseroAudio, createWebAudioSurface } from "./audio.js";

const GAME = fuseroGame.id;
const analytics = startGameAnalytics(GAME);
const metrics = createPlayMetrics(analytics.track, () => performance.now());
const endpoints = createEndpoints(
  {
    basePath: `${import.meta.env.BASE_URL}${GAME}/`,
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
const store = safeStore(() => localStorage),
  names = keys(GAME);
const app = document.querySelector<HTMLElement>("#app")!;
const muted = new URLSearchParams(location.search).has("mute");
const audio = createFuseroAudio({
  base: import.meta.env.BASE_URL,
  forcedMute: muted,
  initiallyEnabled: store.getItem(`${GAME}-sound-enabled`) !== "0",
  now: () => performance.now(),
  fetch: (url, signal) => fetch(url, { signal }),
  open: () =>
    createWebAudioSurface(() =>
      typeof AudioContext === "undefined"
        ? undefined
        : new AudioContext({ latencyHint: "interactive" }),
    ),
});
audio.onChange(() => {
  if (!muted)
    store.setItem(`${GAME}-sound-enabled`, audio.enabled() ? "1" : "0");
});
audio.setVisible(!document.hidden);
for (const type of ["pointerdown", "keydown"])
  document.addEventListener(
    type,
    () => {
      void audio.unlock();
    },
    { passive: true },
  );
document.addEventListener("visibilitychange", () =>
  audio.setVisible(!document.hidden),
);
window.addEventListener("pagehide", () => audio.dispose(), { once: true });
const url = (query = "") =>
  endpoints.appUrl(query + (muted ? `${query ? "&" : "?"}mute` : ""));
let keyboardPlatform = keyboardPreset(
  store.getItem(`${GAME}-keyboard`),
  navigator.platform,
);
let KEY_BITS = keyboardBindings(keyboardPlatform);
const controlLabels = () => ({
  fireKey: keyboardPlatform === "mac" ? "Left Option" : "Left Ctrl",
  jumpKey: keyboardPlatform === "mac" ? "Left Command" : "Left Alt",
  selectKey: keyboardPlatform === "mac" ? "Space" : "Left Shift",
  strafeKey: keyboardPlatform === "mac" ? "C" : "Z",
});
const controlHints = () => {
  const { fireKey, jumpKey, selectKey, strafeKey } = controlLabels();
  return [
    { keys: "← →", action: "Move" },
    { keys: "↑ ↓", action: "Aim" },
    { keys: jumpKey, action: "Jump; detach ninja rope" },
    { keys: fireKey, action: "Fire" },
    { keys: "X", action: "Launch or relaunch ninja rope; jump releases it" },
    { keys: "A / S / 1–5", action: "Previous, next or select weapon slot" },
    { keys: "Hold ← and tap → (or the reverse)", action: "Dig while walking" },
    { keys: `${selectKey} + ← / →`, action: "Change weapon without walking" },
    {
      keys: `${strafeKey} + ← / →`,
      action: "Strafe while keeping your facing direction",
    },
  ];
};
const keyboardHint = () => {
  const { fireKey, jumpKey } = controlLabels();
  return `← → move · ↑ ↓ aim · ${jumpKey} jump / release rope · ${fireKey} fire · X rope · A S / 1–5 weapons · opposite arrow digs`;
};
const arenaDisplay = (wideScreen: boolean) => ({
  wideScreen,
  // A phone's live match is drawn a quarter turn on an upright screen (fuse-ui play-screen): the cave sees it on its side.
  viewport: () =>
    document.documentElement.dataset.fuiPlay === "turned"
      ? { width: window.innerHeight, height: window.innerWidth }
      : { width: window.innerWidth, height: window.innerHeight },
  touchControls: () =>
    matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0,
});
const TOUCH = [
  { keys: "LEFT / RIGHT", action: "Move" },
  { keys: "AIM ↑ / ↓", action: "Aim" },
  { keys: "JUMP / FIRE", action: "Jump and fire" },
  { keys: "ROPE", action: "Launch or relaunch; JUMP releases the rope" },
  { keys: "WEAPON SLOTS", action: "Select one of your five weapons" },
  { keys: "CARVE", action: "Dig into nearby dirt" },
];
const GOAL =
  "Classic deathmatch: choose five weapons, dig, shoot and swing through the cave. The default match ends at 15 kills or six minutes, with automatic respawn after 2.5 seconds. Weapon charge and reload advance only for the selected slot.";

function keyboardOptions(changed?: () => void): HTMLElement {
  const keyboardChoice = el("select");
  keyboardChoice.setAttribute("aria-label", "Keyboard preset");
  for (const [value, label] of [
    ["pc", "Original PC / web"],
    ["mac", "Original Mac"],
  ]) {
    const option = el("option", label);
    option.value = value!;
    keyboardChoice.append(option);
  }
  keyboardChoice.value = keyboardPlatform;
  keyboardChoice.onchange = () => {
    keyboardPlatform = keyboardChoice.value === "mac" ? "mac" : "pc";
    KEY_BITS = keyboardBindings(keyboardPlatform);
    store.setItem(`${GAME}-keyboard`, keyboardPlatform);
    changed?.();
  };
  const keyboardLabel = el("label", "Keyboard", "liero-keyboard-preset");
  keyboardLabel.append(keyboardChoice);
  return keyboardLabel;
}

function header(
  extra: HTMLElement[] = [],
  onOpenChange?: (open: boolean) => void,
  onKeyboardChange?: () => void,
) {
  const bar = el("header", "", "liero-top"),
    brand = el("a", "FUSERO", "liero-brand");
  brand.href = url();
  bar.append(
    createAppPortal({
      document,
      current: GAME,
      base: import.meta.env.BASE_URL,
      search: location.search,
    }).element,
    brand,
    social.element(),
    ...extra,
  );
  return createTopBar({
    element: bar,
    gameId: GAME,
    onOpenChange,
    sound: audio,
    playerOptions: () => keyboardOptions(onKeyboardChange),
  });
}

/** Menu-only simulation, separate from actual play and disposed when hidden. */
function attract(host: HTMLElement) {
  const canvas = el("canvas", "", "liero-attract");
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);
  const arena = createArena(canvas, arenaDisplay(true));
  const world = createWorld(
    713,
    [
      { id: "demo-a", slot: 0, bot: true },
      { id: "demo-b", slot: 1, bot: true },
      { id: "demo-c", slot: 2, bot: true },
    ],
    DEFAULT_SETTINGS,
  );
  const labels = new Map([
    ["demo-a", "FUSE"],
    ["demo-b", "ROPE"],
    ["demo-c", "BOOM"],
  ]);
  let carry = 0;
  return {
    advance() {
      carry += 50;
      while (carry >= OUTER_MS) {
        stepWorld(world, new Map());
        carry -= OUTER_MS;
      }
    },
    render() {
      arena.draw(world, labels, "");
    },
    tick: () => world.step,
    dispose() {
      canvas.remove();
    },
  };
}

export {
  GAME,
  metrics,
  endpoints,
  social,
  store,
  names,
  app,
  audio,
  url,
  keyboardPlatform,
  KEY_BITS,
  controlHints,
  keyboardHint,
  arenaDisplay,
  TOUCH,
  GOAL,
  header,
  attract,
};
