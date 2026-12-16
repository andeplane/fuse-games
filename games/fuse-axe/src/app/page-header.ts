import { isHero } from "../online/names.js";
import { AXE_CONTROLS, AXE_TOUCH_CONTROLS, AXE_GOAL } from "./control-guide.js";
import { HEROES } from "./presenter.js";
import {
  GAME,
  endpoints,
  social,
  store,
  names,
  query,
  withFlags,
} from "./page-services.js";
import { createTopBar, createAppPortal, createHowToPlay, el } from "fuse-ui";

export function header(extra: HTMLElement[] = []): HTMLElement {
  const bar = el("header", "", "fa-top"),
    brand = el("a", "", "fa-brand");
  brand.href = withFlags(endpoints.appUrl());
  brand.append(el("b", "FUSE"), el("b", "AXE"));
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
    sound: {
      forcedMute: query.has("mute"),
      enabled: () =>
        store.getItem(names.music) !== "0" ||
        store.getItem(names.effects) !== "0",
      setEnabled: (on) => {
        if (query.has("mute")) return;
        store.setItem(names.music, on ? "1" : "0");
        store.setItem(names.effects, on ? "1" : "0");
      },
    },
  });
}
export function keyHelp(): HTMLElement {
  return createHowToPlay({
    controls: AXE_CONTROLS,
    touchControls: AXE_TOUCH_CONTROLS,
    goal: AXE_GOAL,
  });
}
/** A hero's badge: its initial on its colour, until the sprites arrive. */
export function badge(hero: string): HTMLElement {
  const info = isHero(hero) ? HEROES[hero] : undefined,
    mark = el("span", info?.name[0] ?? "?", "fa-badge");
  if (info) mark.style.setProperty("--hero", info.color);
  return mark;
}
