import { createTopBar } from "fuse-ui";
import { createAppPortal, el } from "fuse-ui";
import { endpoints, GAME, BASE, social } from "./page-services.js";

/**
 * The top bar. `allGames` adds an "ALL GAMES" button that opens the app portal's list of games.
 */
export function header(
  extra: HTMLElement[] = [],
  allGames = false,
): HTMLElement {
  const bar = el("header", "", "fl-top"),
    brand = el("a", "", "fl-brand");
  brand.href = endpoints.appUrl();
  brand.append(el("span", "FUSETOWN"), el("small", "A FUSE GAME"));
  const portal = createAppPortal({
    document,
    current: GAME,
    base: BASE,
    search: location.search,
  });
  bar.append(portal.element, brand, social.element(), ...extra);
  if (allGames) {
    const button = el("button", "ALL GAMES", "fl-back");
    button.type = "button";
    button.addEventListener("click", () => portal.open());
    bar.append(button);
  }
  return createTopBar({ element: bar, gameId: GAME });
}

let matchBar: HTMLElement | undefined;
export function matchMenu(
  element: HTMLElement,
  onOpenChange?: (open: boolean) => void,
): HTMLElement {
  const bar = (matchBar ??= el("div", "", "fl-match-menu"));
  for (const previous of bar.querySelectorAll(
    ".fui-game-menu, .fui-game-menu-exit",
  ))
    previous.remove();
  bar.append(element);
  return createTopBar({
    element: bar,
    gameId: GAME,
    music: false,
    onOpenChange: (open) => onOpenChange?.(open),
  });
}
