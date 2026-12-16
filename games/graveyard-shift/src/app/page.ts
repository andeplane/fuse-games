import { createTopBar, createHowToPlay, type HowToPlayOptions } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { createEndpoints } from "fuse-network-fe";
import { button, createAppPortal, el } from "fuse-ui";
import type { GraveyardRuntime } from "../online/runtime.js";
import type { View } from "../online/game.js";
import { CEMETERY_HEIGHT, CEMETERY_WIDTH } from "../render/scene.js";
import { keys, safeStore } from "./session.js";
import { NightAudio } from "./audio.js";
import { createPlayMetrics, startGameAnalytics } from "fuse-ui/play-metrics";
import { createPartyGame, partyGameSession } from "fuse-ui/party-game";

export function createPage() {
  const GAME = "graveyard-shift",
    app = document.querySelector<HTMLElement>("#app")!,
    store = safeStore(() => localStorage),
    names = keys(GAME),
    query = new URLSearchParams(location.search);
  /** `?lead=off` draws the old way, the newest folded tick as it is, to compare the feel against. */
  const drawAhead = query.get("lead") !== "off",
    /** `?probe` publishes where this device's hunter was last drawn, for `scripts/lead-press-latency.ts`. */
    probe = query.has("probe");
  const assignment = partyGameSession(GAME);
  const party = createPartyGame(assignment);
  const analytics = startGameAnalytics(GAME);
  const observePlay = createPlayMetrics(analytics.track, () =>
    performance.now(),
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
  const endpoints = createEndpoints(
    {
      basePath: `${import.meta.env.BASE_URL}${GAME.replaceAll("-", "")}/`,
      apiOrigin: import.meta.env.VITE_API_ORIGIN,
    },
    location.origin,
  );
  const audio = new NightAudio(store, location.search);

  const liveRoom: {
    runtime?: GraveyardRuntime;
    latest?: View;
    self: string;
    alive: boolean;
  } = { self: "", alive: true };
  const url = (search = "") =>
    endpoints.appUrl(
      search + (query.has("mute") ? (search ? "&" : "?") + "mute" : ""),
    );
  function navigate(search = "") {
    liveRoom.runtime?.stop();
    audio.stop();
    location.href = url(search);
  }
  function header(extra: HTMLElement[] = [], leave?: () => void) {
    const h = el("header", "", "top"),
      portal = createAppPortal({
        document,
        current: GAME,
        base: import.meta.env.BASE_URL,
        search: location.search,
      }),
      brand = el("a", "GRAVEYARD SHIFT", "brand");
    brand.href = url();
    if (leave)
      brand.onclick = (event) => {
        if (
          event.button ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        leave();
      };
    h.append(portal.element, brand, social.element(), ...extra);
    return createTopBar({
      element: h,
      gameId: GAME,
      sound: {
        enabled: () => !(audio.prefs.muted.music && audio.prefs.muted.effects),
        forcedMute: audio.silent,
        setEnabled(on) {
          if (on === (audio.prefs.muted.music && audio.prefs.muted.effects))
            audio.toggle();
        },
      },
    });
  }
  const HOW_TO_PLAY: HowToPlayOptions = {
    goal: "Bank the most ghost energy at the shrines in 90 seconds. Only banked energy counts; equal scores share placement.",
    controls: [
      { keys: "WASD / arrows", action: "Move" },
      {
        keys: "J / left mouse",
        action: "Hold to vacuum a ghost in front of you",
      },
      { keys: "Space / K", action: "Pulse to disrupt nearby rivals" },
    ],
    touchControls: [
      { keys: "Direction pad", action: "Hold to move" },
      { keys: "Action buttons", action: "Vacuum ghosts or send a pulse" },
    ],
    rules: [
      "Carry up to five ghosts. Stand still at a gold shrine for 1.25 seconds to bank them; moving interrupts delivery.",
    ],
  };
  function handbook() {
    const d = el("dialog", "", "handbook");
    d.append(
      el("p", "FIELD GUIDE / 01", "eyebrow"),
      el("h2", "Your first night"),
      createHowToPlay(HOW_TO_PLAY),
    );
    const steps = [
      [
        "01 / VACUUM",
        "Face a ghost and hold J or left mouse. Stay in range while its resistance ring drains. Contests reward sustained suction.",
      ],
      [
        "02 / CARRY",
        "Your backpack holds five ghosts. Wisps are worth 1; wraiths are worth 4 and tug you toward them.",
      ],
      [
        "03 / CONTAIN",
        "Stand still at either gold shrine for 1.25 seconds to bank your whole tank. Moving interrupts delivery.",
      ],
      [
        "04 / DISRUPT",
        "Space or K sends an air pulse. It interrupts nearby rivals and releases one of their ghosts. Recharge: 3.5 seconds.",
      ],
    ];
    for (const [a, b] of steps) {
      d.append(el("h3", a), el("p", b));
    }
    d.append(
      el(
        "p",
        "WASD / ARROWS to move • J / MOUSE to vacuum • SPACE / K to pulse. On phones, hold the direction pad and action buttons. Equal banked scores share placement.",
      ),
    );
    const close = button("READY FOR THE NIGHT", "primary");
    close.onclick = () => d.close();
    d.append(close);
    app.append(d);
    d.showModal();
  }
  function canvas() {
    const c = el("canvas", "", "arena");
    c.width = CEMETERY_WIDTH;
    c.height = CEMETERY_HEIGHT;
    c.setAttribute(
      "aria-label",
      "Moonlit cemetery arena with hunters, ghosts and two containment shrines",
    );
    return c;
  }
  return {
    GAME,
    app,
    store,
    names,
    query,
    drawAhead,
    probe,
    assignment,
    party,
    observePlay,
    social,
    endpoints,
    audio,
    liveRoom,
    url,
    navigate,
    header,
    HOW_TO_PLAY,
    handbook,
    canvas,
  };
}
export type Page = ReturnType<typeof createPage>;
