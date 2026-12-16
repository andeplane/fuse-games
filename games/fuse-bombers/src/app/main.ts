import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/portal.css";
import "fuse-ui/components.css";
import "fuse-ui/results.css";
import "./style.css";
import "./screens.css";
import Phaser from "phaser";
import { RoundScene, VIEW_HEIGHT, VIEW_WIDTH } from "../render/round-scene.js";
import { createAudio } from "./audio/index.js";
import { analytics, showLanding, showRoom } from "./online.js";
import { browserSession } from "./browser-session.js";
import { startLocalGame } from "./local-game.js";

const params = new URLSearchParams(window.location.search);
/** Music and effects; `?mute` disables them for this load. */
const audio = createAudio();
const { store, session } = browserSession(params);

/**
 * Boots the game: the Phaser round scene fills the window and the match flow's DOM screens sit on top.
 * Debug flags: `?seed=N` fixes the matches, `?speed=N` runs everything N times as fast, `?touch` forces the touch
 * pads, `?debug` exposes `window.fuseBombers = { game, flow, audio }` for browser tests. `?mute` silences audio.
 */
async function boot(
  route = session,
  confirmSolo?: () => boolean,
): Promise<void> {
  // Phaser rasterises text once, so the pixel font must be ready before the first scene draws.
  try {
    await document.fonts.load('16px "Press Start 2P"');
  } catch {
    // The monospace fallback is still readable; start without the pixel font rather than not at all.
  }
  // The player can still back out of the picker while the font loads.
  if (confirmSolo && !confirmSolo()) return;
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: "app",
    width: VIEW_WIDTH,
    height: VIEW_HEIGHT,
    backgroundColor: "#0b1020",
    banner: false,
    audio: { noAudio: true }, // Sound is ./audio's, not Phaser's.
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
  });
  game.scene.add(RoundScene.KEY, RoundScene);
  if (route.kind === "room" || route.kind === "solo")
    return showRoom(route, { store, audio, game });
  startLocalGame(game, audio, params);
}

if (session.kind === "landing" || session.kind === "invalid")
  showLanding(
    store,
    session.kind === "invalid" ? `${session.code} is not a room code` : "",
    audio,
    (confirmSolo) => {
      void boot({ kind: "solo" }, confirmSolo).catch((error: unknown) => {
        analytics.reportBootFailure(error);
        location.reload();
      });
    },
  );
else
  boot().catch((error: unknown) => {
    analytics.reportBootFailure(error);
    console.error("Fuse Bombers failed to start", error);
  });

// Developer aid: a readout of the one-button input layer.
if (params.has("inputdebug")) {
  import("./input/debug.js")
    .then(({ startInputDebug }) => startInputDebug())
    .catch((error: unknown) => {
      console.error("Input debug overlay failed to start", error);
    });
}
