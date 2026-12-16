import { createTopBar } from "fuse-ui";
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
import { createAppPortal, el, type HowToPlayOptions } from "fuse-ui";
import { TUNING, fuseFrogsGame } from "../game/index.js";
import { createFrogSounds } from "./sound.js";
import { keys, safeStore } from "fuse-ui/room-session";

const GAME = fuseFrogsGame.id;
const query = new URLSearchParams(location.search);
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
/** Seat colours, as the lobby and the results show them. */
const COLORS = ["#ffb43c", "#16e7ff", "#ff2e9d", "#b6ff4d", "#a78bfa"];
const app = document.querySelector<HTMLElement>("#app")!;
/** One sound bus for the page: the header's mute and the shared volumes apply, `?mute` keeps a preview silent. */
const audio = createGameAudio(
  browserAudioDependencies(safeStorage(() => localStorage)),
  { forceMute: query.has("mute") },
);
bindAudioInput(audio, document, window);
const audioControl = createAudioControl(document, audio);
const sounds = createFrogSounds(audio);
const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
const reducedMotion = () => motionQuery?.matches ?? false;
const coarse = () => window.matchMedia?.("(pointer: coarse)").matches ?? false;

const TAGLINE =
  "Tap frogs until they all glow the same colour. Each swarm buys you more time.";
const GOAL =
  "Make every frog in the swarm glow the same colour before your clock runs out. Each swarm you clear deals a new one and adds time.";
const CONTROLS = [
  { keys: "Click a frog", action: "Flip its colour" },
  { keys: "Esc", action: "Pause alone, or open a room's menu" },
];
const TOUCH_CONTROLS = [
  { keys: "Tap a frog", action: "Flip its colour" },
  { keys: "Several fingers", action: "Tap several frogs at once" },
];
const RULES = [
  "A tap flips one frog between amber and cyan. Amber frogs have a dot on the back, cyan frogs a stripe.",
  "Either colour clears the swarm: flip the odd ones out.",
  `Your clock starts at ${TUNING.startMs / 1000} s. The first swarms add ${TUNING.bands[0]!.bonusMs / 1000} s each, later ones less.`,
  `The clock never holds more than ${TUNING.capMs / 1000} s.`,
  "Alone you can pause (Esc or the menu). Rooms never pause: everyone races the same swarms at once.",
];
const GUIDE: HowToPlayOptions = {
  goal: GOAL,
  controls: CONTROLS,
  touchControls: TOUCH_CONTROLS,
  rules: RULES,
  keycaps: false,
};

function header(
  extra: HTMLElement[] = [],
  onOpenChange?: (open: boolean) => void,
): HTMLElement {
  const bar = el("header", "", "frogs-top"),
    brand = el("a", "", "frogs-brand");
  brand.href = endpoints.appUrl();
  brand.append(el("span", "FUSE FROGS"), el("small", "A FUSE GAME"));
  // Every game opens the app portal top left; it lists the games that have a portal.json.
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  bar.append(
    portal.element,
    brand,
    social.element(),
    audioControl.element,
    ...extra,
  );
  return createTopBar({
    element: bar,
    gameId: GAME,
    sound: audioControl.sound,
    ...(onOpenChange ? { onOpenChange } : {}),
  });
}

/** A link within the game that keeps this page's developer flags (`?mute`). */
const withFlags = (search: string) => {
  const flags = ["mute"].filter((flag) => query.has(flag));
  if (!flags.length) return endpoints.appUrl(search);
  return endpoints.appUrl(
    `${search}${search.includes("?") ? "&" : "?"}${flags.join("&")}`,
  );
};

export {
  GAME,
  query,
  reportPlay,
  endpoints,
  social,
  store,
  names,
  secret,
  COLORS,
  app,
  audio,
  sounds,
  reducedMotion,
  coarse,
  TAGLINE,
  GOAL,
  CONTROLS,
  TOUCH_CONTROLS,
  GUIDE,
  header,
  withFlags,
};
