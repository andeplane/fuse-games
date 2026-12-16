import { createRoom, validRoomCode } from "fuse-network-fe";
import {
  createGameMenu,
  createHowToPlay,
  createLandingCard,
  el,
  enterSolo,
} from "fuse-ui";
import { roomFailure } from "fuse-ui/room-session";
import {
  audio,
  controllerGuide,
  endpoints,
  GAME,
  store,
  names,
  withFlags,
  muted,
  coarse,
  app,
} from "./page-services.js";
import { howToPlay } from "./driver-guide.js";
import { header } from "./page-header.js";

// ---- the splash ----
export function landing(room: (solo: boolean) => void): void {
  document.body.classList.add("ff-landing-page");
  audio.mood("menu");
  const splash = el("section", "", "ff-splash");
  const card = createLandingCard({
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSE FREIGHT",
    howToPlay: [createHowToPlay(controllerGuide), howToPlay()],
    tagline:
      "Little trains, big plans. Collect loose carts, cut your rivals' tails and deliver before the whistle.",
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
  const back = el("a", "All games", "ff-back");
  back.href = import.meta.env.BASE_URL + (muted ? "?mute" : "");
  const front = el("div", "", "ff-splash-front");
  front.append(card.element);
  splash.append(front);
  const menu = createGameMenu(controllerGuide);
  menu.update({ canLobby: false, touch: coarse() });
  app.replaceChildren(header([back, menu.element]), splash);
}
