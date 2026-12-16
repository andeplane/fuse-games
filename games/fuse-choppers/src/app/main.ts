import { enterSolo } from "fuse-ui";
import "fuse-ui/social.css";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "./style.css";
import { createRoom, validRoomCode } from "fuse-network-fe";
import { createGameMenu, createLandingCard, el } from "fuse-ui";
import { roomFailure } from "fuse-ui/room-session";
import { createPage } from "./page.js";
import { launch } from "./room.js";

/**
 * The page's glue: it reads the query, builds the screens from fuse-ui components and its own HUD, wires the
 * runtime to the transport, draws every animation frame from the runtime's frame timing and turns keys and touches
 * into held control bits. The decisions live in the presenter, the renderer and the engine.
 */
const page = createPage();
const {
  GAME,
  assignment,
  endpoints,
  store,
  names,
  pilotPicker,
  query,
  muted,
  app,
  withFlags,
  coarse,
  flightGuide,
  devSettings,
  header,
} = page;
function landing(): void {
  const card = createLandingCard({
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSE CHOPPERS",
    howToPlay: () => flightGuide(devSettings().lift),
    tagline:
      "Hold to climb, let go to fall. The cave scrolls, the crush zone closes in and your friends' shots knock you about. Be the last chopper flying, or first through the exit.",
    soloText: "PLAY SOLO VS BOTS",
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
  card.create.parentElement!.before(pilotPicker());
  const back = el("a", "All games", "fc-back");
  back.href = import.meta.env.BASE_URL + (muted ? "?mute" : "");
  const menu = createGameMenu(flightGuide(devSettings().lift));
  menu.update({ canLobby: false, touch: coarse() });
  const top = header([back, menu.element]);
  top.classList.add("fc-entrance-header");
  app.replaceChildren(top, card.element);
}

function room(solo: boolean) {
  launch(page, solo);
}
if (assignment) room(false);
else if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing();
