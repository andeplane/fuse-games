import { createHowToPlay, createTopBar, openTopBarRadio } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { createPartyGame, partyGameSession } from "fuse-ui/party-game";
import { AVATAR_ATLAS } from "fuse-ui/assets";
import { pilotPosition } from "../render/pilots.js";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { createAppPortal, createPicker, el } from "fuse-ui";
import {
  COMBAT_MODES,
  DEFAULT_SETTINGS,
  LIFT_MODES,
  type Settings,
} from "../engine/index.js";
import { chopperGame } from "../online/game.js";
import { createSfx } from "./audio.js";
import { createChopperRadio } from "./radio.js";
import { keys, safeStore } from "fuse-ui/room-session";

function pilots(GAME: string, store: ReturnType<typeof safeStore>) {
  const avatarKey = `${GAME}-avatar`;
  const avatarUrl = `${import.meta.env.BASE_URL}${AVATAR_ATLAS.url.slice(1)}`;
  const chosenAvatar = () => {
    const saved =
      store.getItem(avatarKey) ?? store.getItem("fuse-riders-avatar");
    return AVATAR_ATLAS.frames.find((id) => id === saved) ?? "fox";
  };
  const portrait = (id: string, slot = 0) => {
    const node = el("span", "", "fc-pilot");
    node.style.backgroundImage = `url(${avatarUrl})`;
    node.style.backgroundPosition = pilotPosition(id, slot);
    node.setAttribute("aria-hidden", "true");
    return node;
  };
  const pilotPicker = () => {
    const picker = createPicker({
      legend: "YOUR PILOT",
      choices: AVATAR_ATLAS.frames.map((id) => ({
        id,
        label: id.toUpperCase(),
      })),
      selected: chosenAvatar(),
      art: portrait,
      onPick: (id) => store.setItem(avatarKey, id),
      fold: {
        summary: (id) => {
          const identity = el("span", "", "fc-pilot-identity");
          identity.append(
            el("small", "YOUR PILOT"),
            el("strong", id.toUpperCase()),
          );
          return [portrait(id), identity];
        },
        changeText: "CHANGE ›",
        label: (id) => `Change pilot: ${id}`,
      },
    });
    const container = el("div", "", "fc-pilot-picker");
    container.append(picker.summary!, picker.element);
    return container;
  };

  return { avatarUrl, chosenAvatar, portrait, pilotPicker };
}
function pageAudio(store: ReturnType<typeof safeStore>, muted: boolean) {
  const soundKey = "fuse-choppers-sound";
  let soundEnabled = !muted && store.getItem(soundKey) !== "off";
  let activeSfx: ReturnType<typeof createSfx> | undefined;
  const sound = {
    forcedMute: muted,
    enabled: () => soundEnabled,
    setEnabled(on: boolean) {
      if (muted) return;
      soundEnabled = on;
      store.setItem(soundKey, on ? "on" : "off");
      radio.setMuted(!on);
      activeSfx?.setMuted(!on);
    },
  };
  const radio = createChopperRadio({
    document,
    player: new Audio(),
    store,
    baseUrl: import.meta.env.BASE_URL,
    muted,
  });
  radio.setMuted(!soundEnabled);
  document.addEventListener("keydown", (event) => {
    if (
      event.code === "KeyA" &&
      event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      !event.shiftKey
    ) {
      event.preventDefault();
      const top = document.querySelector<HTMLElement>(".fc-top");
      if (top && !document.querySelector("dialog[open]")) openTopBarRadio(top);
    }
  });
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) radio.destroy();
  });

  function startAudio() {
    const sfx = createSfx(muted);
    activeSfx = sfx;
    sfx.setMuted(!soundEnabled);

    return sfx;
  }
  return { sound, radio, startAudio };
}
const setText = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
const coarse = () => matchMedia("(pointer: coarse)").matches;
const controllerGuide = {
  controls: [
    { keys: "SPACE / W / ↑", action: "Hold to climb; release to fall" },
    { keys: "A D / ← →", action: "Fly left and right" },
    { keys: "F / J / K / ENTER / CLICK", action: "Fire at rivals and drones" },
    { keys: "S / ↓", action: "Dive in the W/S thrust trial only" },
  ],
  touchControls: [
    {
      keys: "LIFT",
      action: "Hold to climb; release to fall (UP in the thrust trial)",
    },
    { keys: "◀ / ▶", action: "Fly left and right" },
    { keys: "FIRE", action: "Fire at rivals and drones" },
    { keys: "DIVE", action: "Fly down in the W/S thrust trial only" },
  ],
  goal: "Stay out of the crush zone. Be the last chopper flying, or first through the exit.",
} as const;
const flightGuide = (lift: Settings["lift"]) => ({
  ...controllerGuide,
  controls: controllerGuide.controls
    .filter((hint) => lift === "thrust" || hint.keys !== "S / ↓")
    .map((hint, index) =>
      index === 0 && lift === "thrust"
        ? { ...hint, action: "Hold to fly up; release to hover" }
        : hint,
    ),
  touchControls: controllerGuide.touchControls
    .filter((hint) => lift === "thrust" || hint.keys !== "DIVE")
    .map((hint, index) =>
      index === 0
        ? {
            ...hint,
            keys: lift === "thrust" ? "UP" : "LIFT",
            action:
              lift === "thrust"
                ? "Hold to fly up; release to hover"
                : "Hold to climb; release to fall",
          }
        : hint,
    ),
});

/**
 * Developer switches for the room a page creates (or plays solo): `?lift=thrust` starts on the W/S thrust trial,
 * `?combat=bump` (or `shoot`, `off`) on another nudge mode. The lobby's flight rules change them afterwards.
 */
function keyHelp(): HTMLElement {
  return createHowToPlay(controllerGuide);
}

export function createPage() {
  const GAME = chopperGame.id;
  const assignment = partyGameSession(GAME);
  const party = createPartyGame(assignment);
  const analytics = startGameAnalytics(GAME);
  const reportPlay = createPlayMetrics(analytics.track, () =>
    performance.now(),
  );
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

  const { avatarUrl, chosenAvatar, portrait, pilotPicker } = pilots(
    GAME,
    store,
  );
  const query = new URLSearchParams(location.search);
  const muted = query.has("mute");

  const { sound, radio, startAudio } = pageAudio(store, muted);
  const autopilot = query.has("autopilot");
  /** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
  const drawAhead = query.get("lead") !== "off";
  /** `?probe` publishes where this device's chopper was last drawn, for the press-to-picture measurement. */
  const probe = query.has("probe");
  const app = document.querySelector<HTMLElement>("#app")!;
  const secret = () => uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
  /** A link within the game that keeps this page's developer flags: `mute`, `autopilot`, `lift`, `combat`, `lead` and `probe`. */
  const DEV_FLAGS = [
    "mute",
    "autopilot",
    "lift",
    "combat",
    "lead",
    "probe",
  ] as const;
  const withFlags = (path: string) => {
    const kept = DEV_FLAGS.filter((flag) => query.has(flag)).map((flag) =>
      query.get(flag)
        ? `${flag}=${encodeURIComponent(query.get(flag)!)}`
        : flag,
    );
    return kept.length
      ? `${path}${path.includes("?") ? "&" : "?"}${kept.join("&")}`
      : path;
  };
  function devSettings(): Settings {
    const lift = query.get("lift"),
      combat = query.get("combat");
    return {
      ...DEFAULT_SETTINGS,
      ...(LIFT_MODES.find((mode) => mode === lift)
        ? { lift: lift as Settings["lift"] }
        : {}),
      ...(COMBAT_MODES.find((mode) => mode === combat)
        ? { combat: combat as Settings["combat"] }
        : {}),
    };
  }

  function logo(): HTMLElement {
    const brand = el("a", "", "fc-brand");
    brand.href = withFlags(endpoints.appUrl());
    brand.append(
      el("b", "FUSE", "fc-brand-fuse"),
      el("b", "CHOPPERS", "fc-brand-choppers"),
      el("small", "MULTIPLAYER CAVE CHAOS"),
    );
    return brand;
  }
  function header(extra: HTMLElement[] = []): HTMLElement {
    const bar = el("header", "", "fc-top");
    const portal = createAppPortal({
      document,
      current: GAME,
      base: import.meta.env.BASE_URL,
      search: location.search,
    });
    bar.append(portal.element, logo(), social.element(), ...extra);
    return createTopBar({
      element: bar,
      gameId: GAME,
      sound,
      music: false,
      radioControls: radio.element,
      playerOptions: () => radio.volumeControl,
    });
  }

  return {
    GAME,
    assignment,
    party,
    reportPlay,
    endpoints,
    social,
    store,
    names,
    avatarUrl,
    chosenAvatar,
    portrait,
    pilotPicker,
    query,
    muted,
    autopilot,
    drawAhead,
    probe,
    app,
    secret,
    withFlags,
    setText,
    coarse,
    controllerGuide,
    flightGuide,
    devSettings,
    logo,
    header,
    keyHelp,
    startAudio,
  };
}
export type FlightPage = ReturnType<typeof createPage>;
