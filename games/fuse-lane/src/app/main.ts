import { browserPlaytestFor } from "fuse-ui/playtest";
import "fuse-ui/social.css";
import "@fontsource-variable/nunito";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "./fuseLane.css";
import { menu, startLocal, local } from "./landing.js";
import { GAME, store, reports } from "./page-services.js";
import { LocalRuntime } from "./local-runtime.js";
import { SETUP_KEY, parseStoredSetup } from "./menu.js";
import { room } from "./online-session.js";
const query = new URLSearchParams(location.search);
browserPlaytestFor(document, GAME, () => reports.snapshot?.());
if (query.has("room")) room();
else if (query.get("solo") === "1") {
  // A quick game with the remembered setup (or one player against one AI): the menu's START without the menu.
  // A reload (pull to refresh, a discarded tab) picks the saved game up again rather than overwriting it.
  const saved = LocalRuntime.saved(store);
  if (saved) local(saved, true);
  else startLocal(parseStoredSetup(store.getItem(SETUP_KEY)));
} else menu();
