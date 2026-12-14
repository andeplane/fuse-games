import { createTopBar } from "fuse-ui";
import { createAppPortal, PORTAL_GAMES } from "fuse-ui/portal";
import { createBrowserAnalytics } from "fuse-ui/analytics";
import { isEmbeddedPage } from "fuse-ui/embedded";
import { createHome } from "./home.js";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "./home.css";

export function mountHome(app: HTMLElement, base: string) {
  const { search } = location;
  const analytics = createBrowserAnalytics("fuseos");
  analytics.start({ role: "home" });
  analytics.track("App Opened", { embedded: isEmbeddedPage(window) });
  const header = document.createElement("header");
  const portal = createAppPortal({
    document,
    current: "",
    search,
    base: new URL(base, document.baseURI).href,
  });
  header.append(portal.element);
  createTopBar({ element: header, gameId: "fuseos", music: false });

  const home = createHome({
    document,
    games: PORTAL_GAMES,
    base,
    muted: new URLSearchParams(search).has("mute"),
    navigate: (url) => location.assign(url),
    gameLaunched: (game) =>
      analytics.track("Game Launched", { game, launch: "tab" }),
    openGames() {
      history.pushState({ fromMenu: true }, "", "#games");
      home.showGames(true);
    },
    closeGames() {
      if (history.state?.fromMenu) history.back();
      else {
        history.replaceState(null, "", location.pathname + search);
        home.showGames(false);
      }
    },
  });
  app.replaceChildren(header, home.front, home.catalogue);
  const sync = () => home.showGames(location.hash === "#games");
  window.addEventListener("popstate", sync);
  if (location.hash === "#games") sync();
}
