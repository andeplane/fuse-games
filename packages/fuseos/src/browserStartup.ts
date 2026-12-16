import { PORTAL_GAMES } from "fuse-ui/portal";
import { createFuseGameRegistry } from "./fusegames/registry";
import { withLauncherOnBoot } from "./launcher/launcherBoot";
import { LocalStorageDialUpSession } from "./sounds/dialup/dialUpSession";
import {
  effectiveGameLaunch,
  LocalStorageFuseOsPrefsStore,
} from "./settings/fuseosPrefsStore";
import { browserLaunchDevice } from "./settings/launchDevice";
import {
  deepLinkContents,
  deepLinkRedirect,
  parseOpenParam,
  withoutOpenParam,
} from "./state/deepLink";
import { LocalStorageStateStore } from "./state/stateStore";
import { parseFoldParam, withoutFoldParam } from "./system32/demoTrigger";
import type { System32Deps } from "./system32/system32Deps";
import { defaultSystem32Deps } from "./system32/system32Deps";
import { defaultWindowsDeps } from "./windows/windowsDepsContext";
import { siteBase } from "./siteBase";
export function browserStartup() {
  const base = siteBase;
  const search = window.location.search;
  // Read once: `?mute` carries over to every game the desktop embeds (AGENTS.md asks previews to open muted).
  const muted = new URLSearchParams(search).has("mute");
  const games = createFuseGameRegistry({ games: PORTAL_GAMES, base, muted });
  const prefsStore = new LocalStorageFuseOsPrefsStore();

  // `?open=fuseball,paint` opens those windows once, then leaves the address so a reload does not repeat it.
  const openIds = parseOpenParam(search);
  // Where games open in a tab (a phone, or the Games applet's choice) a link to a game is the game itself: no
  // desktop boots, and the game's own page reports its opening.
  const redirect = deepLinkRedirect(
    openIds,
    games,
    effectiveGameLaunch(prefsStore.get(), browserLaunchDevice()),
  );
  const initialOpen = redirect ? [] : deepLinkContents(openIds, games);
  if (!redirect && initialOpen.length > 0)
    window.history.replaceState(
      window.history.state,
      "",
      withoutOpenParam(window.location.href),
    );

  // `?fold=now|stage:N|bsod` plays the SYSTEM32 gag for a demo or a screenshot; dropped from the
  // address the same way so the fake restart, or a reload, boots a healthy desktop.
  const foldDemo = parseFoldParam(search);
  if (foldDemo)
    window.history.replaceState(
      window.history.state,
      "",
      withoutFoldParam(window.location.href),
    );
  const system32Deps: System32Deps = { ...defaultSystem32Deps, demo: foldDemo };

  // Winamp (queued, not playing), Fusteam and Messenger open on boot. The first completed dial-up is remembered.
  // Deep-link windows land above the startup programs.
  const dialUpSession = new LocalStorageDialUpSession();
  const store = withLauncherOnBoot(
    new LocalStorageStateStore(),
    defaultWindowsDeps.getViewport,
    dialUpSession,
  );
  return {
    search,
    muted,
    games,
    prefsStore,
    redirect,
    initialOpen,
    system32Deps,
    dialUpSession,
    store,
  };
}
