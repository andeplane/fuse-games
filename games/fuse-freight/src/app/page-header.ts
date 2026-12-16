import { createTopBar } from "fuse-ui";
import { createAppPortal, el } from "fuse-ui";
import { savePrefs } from "./audio.js";
import {
  withFlags,
  endpoints,
  GAME,
  social,
  audio,
  store,
} from "./page-services.js";

// ---- shared pieces ----
function logo(): HTMLElement {
  const brand = el("a", "", "ff-brand");
  brand.href = withFlags(endpoints.appUrl());
  brand.append(
    el("b", "FUSE", "ff-brand-fuse"),
    el("b", "FREIGHT", "ff-brand-freight"),
  );
  return brand;
}
export function header(extra: HTMLElement[] = []): HTMLElement {
  const bar = el("header", "", "ff-top");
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
    sound: {
      enabled: () => !audio.prefs.muted.music || !audio.prefs.muted.effects,
      forcedMute: audio.silenced,
      setEnabled: (on) => {
        if (audio.silenced) return;
        audio.setMuted("music", !on);
        audio.setMuted("effects", !on);
        savePrefs(store, audio.prefs);
        if (on) audio.resume();
      },
    },
  });
}
