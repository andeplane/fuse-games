import "fuse-ui/social.css";
import { createAppPortal } from "fuse-ui";
import { mountFuseCraft } from "./app.js";
import { createBrowserMapRepository } from "./map-repository.js";
import { createPreferencesStore } from "./preferences.js";
import { createBrowserAudio } from "./audio.js";
import { createFullscreenControl } from "./screen.js";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "./fuse-craft.css";
import { createBrowserSessions } from "./browser-sessions.js";
import { prepareDisplay } from "./browser-display.js";
const sessions = createBrowserSessions();
const root = document.getElementById("app");
if (!root) throw new Error("Fuse Craft mount point is missing");
const display = prepareDisplay(root);
// Real full screen for the game itself, so the mouse stays in the window and
// edge scrolling works at every side.
const fullscreen = createFullscreenControl(document, root);

mountFuseCraft(root, {
  touch: matchMedia("(pointer: coarse)").matches,
  // The shared portal of every Fuse game, first in each header.
  portal: () =>
    createAppPortal({
      document,
      current: "fuse-craft",
      base: import.meta.env.BASE_URL,
      search: location.search,
    }).element,
  ...sessions,
  maps: createBrowserMapRepository(fetch.bind(globalThis)),
  preferences: createPreferencesStore(localStorage),
  audio: createBrowserAudio(new URLSearchParams(location.search).has("mute")),
  forcedMute: new URLSearchParams(location.search).has("mute"),
  ...display(),
  ...(fullscreen ? { fullscreen } : {}),
  debug: new URLSearchParams(location.search).has("debug"),
  animationClock: () => performance.now(),
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (handle) => cancelAnimationFrame(handle),
});
