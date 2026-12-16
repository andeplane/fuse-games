import { createTopBar } from "fuse-ui";
import { createAppPortal } from "fuse-ui/portal";
import { el } from "fuse-ui";
import { GAME, social, audioControl } from "./page-services.js";

export function header(extra: HTMLElement[] = []): HTMLElement {
  const bar = el("header", "", "fd-top");
  const brand = el("a", "FUSE DRIVERS", "fd-brand");
  (brand as HTMLAnchorElement).href = import.meta.env.BASE_URL;
  bar.append(
    createAppPortal({
      document,
      current: GAME,
      base: import.meta.env.BASE_URL,
      search: location.search,
    }).element,
    brand,
    social.element(),
    audioControl.element,
    ...extra,
  );
  return createTopBar({
    element: bar,
    gameId: GAME,
    sound: audioControl.sound,
  });
}
