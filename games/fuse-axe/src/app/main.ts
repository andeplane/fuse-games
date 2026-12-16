import "fuse-ui/social.css";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "./style.css";
import { createRoom, validRoomCode } from "fuse-network-fe";
import { AXE_CONTROLS, AXE_TOUCH_CONTROLS, AXE_GOAL } from "./control-guide.js";
import { roomFailure } from "./session.js";
import {
  GAME,
  endpoints,
  store,
  names,
  query,
  app,
  withFlags,
} from "./page-services.js";
import { header } from "./page-header.js";
import { room } from "./room.js";
import { enterSolo, createGameMenu, createLandingCard, el } from "fuse-ui";

/**
 * The page's glue: it reads the query, builds the screens from fuse-ui components, wires the runtime to the
 * transport, draws every animation frame into the native 320 × 180 canvas and scales it up by whole numbers, and turns
 * keys, touches and gamepads into held control bits. The decisions live in the presenter, the pads, the scene and the
 * engine.
 */
function landing(): void {
  const menu = createGameMenu({
    controls: AXE_CONTROLS,
    touchControls: AXE_TOUCH_CONTROLS,
    goal: AXE_GOAL,
  });
  menu.update({
    canLobby: false,
    canLeave: false,
    touch: matchMedia("(pointer: coarse)").matches,
  });
  const card = createLandingCard({
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSE AXE",
    howToPlay: {
      controls: AXE_CONTROLS,
      touchControls: AXE_TOUCH_CONTROLS,
      goal: AXE_GOAL,
    },
    tagline:
      "Three heroes take the road east to the Dark Keep. Cleave through Vorhal's raiders alone or with up to four friends.",
    soloText: "PLAY SOLO",
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      location.href = withFlags(endpoints.appUrl(`?room=${room.code}`));
    },
    onSolo: () => {
      menu.dispose();
      enterSolo(window, withFlags(endpoints.appUrl("?solo=1")), () =>
        room(true),
      );
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = withFlags(endpoints.appUrl(`?room=${code}`));
    },
  });
  const back = el("a", "All games", "fa-back");
  back.href = import.meta.env.BASE_URL + (query.has("mute") ? "?mute" : "");
  app.replaceChildren(header([back, menu.element]), card.element);
}

if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing();
