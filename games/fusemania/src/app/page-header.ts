import { createAppPortal, createTopBar, el } from "fuse-ui";
import { COLUMN_ACTIONS, keyLabel } from "./prefs.js";
import { createSettingsPanel } from "./settings.js";
import { SPEED_KEYS_HINT } from "./play-menu.js";
import {
  GAME,
  BASE,
  endpoints,
  social,
  audio,
  audioControl,
  prefs,
  withFlags,
  updatePrefs,
} from "./page-services.js";

export const guide = () => ({
  controls: [
    ...COLUMN_ACTIONS.map((action) => ({
      keys: prefs.keys[action].map(keyLabel).join(" / "),
      action: `${action[0]!.toUpperCase()}${action.slice(1)} arrow`,
    })),
    {
      keys: prefs.keys.item.map(keyLabel).join(" / ") || "—",
      action: "Throw your power-up (battle)",
    },
    SPEED_KEYS_HINT,
    { keys: "Esc", action: "Pause, or a room's menu" },
  ],
  touchControls: [
    {
      keys: "← ↓ ↑ →",
      action: "Tap the pad when its arrow reaches the target",
    },
    { keys: "ITEM", action: "Throw your power-up (battle)" },
  ],
  goal: "Hit each arrow as it reaches the targets, on the beat. Hold the long ones, keep off the mines.",
});
export const quickGuide = () => ({
  ...guide(),
  goal: "Hit the arrows on the beat. Hold the long ones, keep off the mines.",
});

function logo(): HTMLElement {
  const brand = el("a", "", "fm-brand");
  brand.href = withFlags(endpoints.appUrl());
  brand.append(
    el("b", "FUSE", "fm-brand-fuse"),
    el("b", "MANIA", "fm-brand-mania"),
    el("small", "ARROWS ON THE BEAT"),
  );
  return brand;
}
export function header(
  extra: HTMLElement[] = [],
  getSettings?: () => ReturnType<typeof settingsPanel>,
): HTMLElement {
  let panel: ReturnType<typeof settingsPanel> | undefined;
  const bar = el("header", "", "fm-top");
  const portal = createAppPortal({
    document,
    current: GAME,
    base: BASE,
    search: location.search,
  });
  bar.append(
    portal.element,
    logo(),
    social.element(),
    audioControl.element,
    ...extra,
  );
  return createTopBar({
    // No shared radio here: the song being played is the music, on the audio clock the arrows follow.
    music: false,
    element: bar,
    gameId: GAME,
    sound: audioControl.sound,
    playerOptions: () => {
      panel ??= getSettings?.() ?? settingsPanel();
      panel.refresh();
      return panel.element;
    },
    onPlayerOptionsClose: () => panel?.cancel(),
  });
}

/** The keys, the scroll and the timing offsets, saved the moment they change. */
export function settingsPanel(onChange?: () => void) {
  return createSettingsPanel({
    document,
    prefs: () => prefs,
    onChange(next) {
      updatePrefs(next);
      onChange?.();
    },
    audio,
    now: () => performance.now(),
    every(run, ms) {
      const id = setInterval(run, ms);
      return () => clearInterval(id);
    },
  });
}
