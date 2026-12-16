import { createHowToPlay, createTopBar } from "fuse-ui";
import { createAppPortal, el } from "fuse-ui";
import { FUSEBALL_SONGS } from "./audio.js";
import {
  withFlags,
  endpoints,
  GAME,
  social,
  audioControl,
} from "./page-services.js";

export const GUIDE = {
  controls: [
    { keys: "A D / ← →", action: "Run, and steer in the air" },
    {
      keys: "SPACE / J / K",
      action: "Jump. Next to the ball, the jump lifts it",
    },
    {
      keys: "SPACE in the air",
      action: "Air-jump, as often as you like: each leaves a bubble",
    },
    { keys: "Hold SPACE", action: "Harden your bubble: nothing pops it" },
    { keys: "S / ↓ + SPACE", action: "Slide on the ground, drop in the air" },
  ],
  touchControls: [
    { keys: "STICK", action: "Run, and steer in the air" },
    { keys: "JUMP", action: "Jump. Next to the ball, the jump lifts it" },
    {
      keys: "JUMP in the air",
      action: "Air-jump, as often as you like: each leaves a bubble",
    },
    { keys: "Hold JUMP", action: "Harden your bubble: nothing pops it" },
    {
      keys: "STICK down + JUMP",
      action: "Slide on the ground, drop in the air",
    },
  ],
  goal: "Knock the ball into the goal in YOUR colour to score and zap the other rider. First to 3 wins.",
} as const;

/** The same in three lines, for the reminder over a match's first countdown. */
export const QUICK_GUIDE = {
  controls: [
    { keys: "A D / ← →", action: "Run and steer" },
    { keys: "SPACE / J / K", action: "Jump, lift the ball, air-jump" },
    { keys: "S / ↓ + SPACE", action: "Slide or drop" },
  ],
  touchControls: [
    { keys: "STICK", action: "Run and steer" },
    { keys: "JUMP", action: "Jump, lift the ball, air-jump" },
    { keys: "STICK down + JUMP", action: "Slide or drop" },
  ],
  goal: "Score in the goal in YOUR colour. First to 3.",
} as const;

function logo(): HTMLElement {
  const brand = el("a", "", "fb-brand");
  brand.href = withFlags(endpoints.appUrl());
  brand.append(
    el("b", "FUSE", "fb-brand-fuse"),
    el("b", "BALL", "fb-brand-ball"),
    el("small", "NEON BALL DUEL"),
  );
  return brand;
}
export function header(
  extra: HTMLElement[] = [],
  onOpenChange?: (open: boolean) => void,
): HTMLElement {
  const bar = el("header", "", "fb-top");
  // Every game opens the app portal top left; it lists the games that have a portal.json.
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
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
    music: FUSEBALL_SONGS,
    element: bar,
    gameId: GAME,
    onOpenChange,
    sound: audioControl.sound,
  });
}

export function keyHelp(): HTMLElement {
  return createHowToPlay(GUIDE);
}
