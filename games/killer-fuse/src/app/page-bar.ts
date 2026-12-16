import { createTopBar } from "fuse-ui";
import { createAppPortal, el } from "fuse-ui";
import {
  withFlags,
  endpoints,
  GAME,
  social,
  store,
  MUTED,
} from "./page-services.js";
import { preferences, forcedMute, soundChoices } from "./preferences.js";

export function header(extra: HTMLElement[] = []): HTMLElement {
  const bar = el("header", "", "kf-top"),
    brand = el("a", "", "kf-brand");
  brand.href = withFlags(endpoints.appUrl());
  brand.append(el("span", "KILLER FUSE"), el("small", "A FUSE GAME"));
  // Every game opens the app portal top left; it lists the games that have a portal.json.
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
    playerOptions: () => preferences(),
    sound: {
      forcedMute,
      enabled: () => !soundChoices().muted,
      setEnabled: (on) => {
        if (forcedMute) return;
        store.setItem(MUTED, on ? "0" : "1");
      },
    },
  });
}
