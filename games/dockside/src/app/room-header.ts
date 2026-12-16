import { createTopBar } from "fuse-ui";
import { createAppPortal, el } from "fuse-ui";
import { localUrl, GAME, social } from "./page-services.js";

export function header(extra: HTMLElement[] = []): HTMLElement {
  const bar = el("header", "", "dockside-top"),
    brand = el("a", "", "dockside-brand");
  brand.href = localUrl();
  brand.append(el("span", "DOCKSIDE"), el("small", "A FUSE GAME"));
  // Every game opens the app portal top left; it lists the games that have a portal.json.
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  bar.append(portal.element, brand, social.element(), ...extra);
  return createTopBar({ element: bar, gameId: GAME });
}
