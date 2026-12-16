import { createHowToPlay, createTopBar } from "fuse-ui";
import { createAppPortal, el } from "fuse-ui";
import { type Settings } from "../online/game.js";
import {
  withFlags,
  endpoints,
  GAME,
  social,
  audioControl,
  createLookPicker,
} from "./page-services.js";

export const GUIDE = {
  controls: [
    { keys: "W / ↑ / SPACE", action: "Jump: tap to hop, hold to jump high" },
    { keys: "S / ↓ / SHIFT", action: "Duck; in the air, dive back down" },
    { keys: "GAMEPAD", action: "A or up jumps, B or down ducks" },
  ],
  touchControls: [
    { keys: "JUMP", action: "Tap to hop, hold to jump high" },
    { keys: "DUCK", action: "Duck; in the air, dive back down" },
  ],
  goal: "Jump the red surges and duck the violet ones. Every hit throws you a step toward the pit; five clean dodges win a step back. Last rider standing takes the round.",
} as const;

export const QUICK_GUIDE = {
  controls: [
    { keys: "W / ↑ / SPACE", action: "Jump the red" },
    { keys: "S / ↓ / SHIFT", action: "Duck the violet" },
  ],
  touchControls: [
    { keys: "JUMP", action: "Jump the red" },
    { keys: "DUCK", action: "Duck the violet" },
  ],
  goal: "Stay on the deck. Last rider standing wins the round.",
} as const;

function logo(): HTMLElement {
  const brand = el("a", "", "fs-brand");
  brand.href = withFlags(endpoints.appUrl());
  brand.append(
    el("b", "FUSE", "fs-brand-fuse"),
    el("b", "SURGE", "fs-brand-surge"),
    el("small", "JUMP IT · DUCK IT"),
  );
  return brand;
}
let lookPicker: HTMLElement | undefined;
export function header(
  extra: HTMLElement[] = [],
  onOpenChange?: (open: boolean) => void,
): HTMLElement {
  const bar = el("header", "", "fs-top");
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
    element: bar,
    gameId: GAME,
    onOpenChange,
    sound: audioControl.sound,
    playerOptions: () => (lookPicker ??= createLookPicker()),
  });
}

export function keyHelp(): HTMLElement {
  return createHowToPlay(GUIDE);
}

export type SettingKey = Exclude<keyof Settings, "display">;
export interface Choice<V> {
  readonly value: V;
  readonly title: string;
}
