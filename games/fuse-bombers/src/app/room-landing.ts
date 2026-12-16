import * as net from "fuse-network-fe";
import * as ui from "fuse-ui";
import type { GameAudio } from "./audio/index.js";
import type { Store } from "./session.js";
import { GOAL, ONLINE_CONTROLS, TOUCH_CONTROLS } from "./controls.js";
import {
  GAME,
  social,
  link,
  endpoints,
  names,
  go,
} from "./room-environment.js";
const { el, button } = ui;
/** What CREATE ROOM says while the room service does not host this game yet (production, before launch). */
const CLOSED = "Online rooms are not open yet: play solo or at this screen";

/** The page under a bar with the app portal and the brand; returns the bar. */
export function page(
  audio: GameAudio | undefined,
  ...parts: HTMLElement[]
): HTMLElement {
  const root = el("div", "", "fui-app fb-online"),
    bar = el("header", "", "fb-bar"),
    brand = el("a", "FUSE BOMBERS");
  brand.href = link();
  const portal = ui.createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  bar.append(portal.element, brand, social.element());
  ui.createTopBar({ element: bar, brand, gameId: GAME, sound: audio?.master });
  root.append(bar, ...parts);
  document.body.append(root);
  return bar;
}

/** The first screen: create or join a room, play against bots, or everyone at this screen (the local lobby). */
export function showLanding(
  store: Store,
  error: string,
  audio: GameAudio,
  startSolo: (confirm: () => boolean) => void,
): void {
  const card = ui.createLandingCard({
    howToPlay: {
      goal: GOAL,
      controls: ONLINE_CONTROLS,
      touchControls: TOUCH_CONTROLS,
    },
    background: async (host, signal) =>
      (await import("./attract.js")).createAttract(host, signal),
    title: "FUSE BOMBERS",
    tagline:
      "Fly a gunship round a floating temple and fire as the launcher turns: online, against bots, or everyone at one screen.",
    soloText: "SOLO VS BOTS",
    async onCreate() {
      const room = await net
        .createRoom(endpoints.apiUrl, fetch, GAME)
        .catch((failure: Error) => {
          throw /unknown game/i.test(failure.message)
            ? new Error(CLOSED)
            : failure;
        });
      store.setItem(names.host(room.code), room.token);
      // Shared TV is chosen in the room; a new room starts with what this device last chose. Kept with the room, so
      // a reload of its creator's page makes the same room whatever was chosen elsewhere by then.
      store.setItem(
        names.sharedRoom(room.code),
        store.getItem(names.shared) === "1" ? "1" : "0",
      );
      go(`room=${room.code}`);
    },
    onSolo: () => {
      const play = card.solo!;
      if (play.disabled) return;
      play.disabled = true;
      const dialog = card.menu.dialog;
      let cancelled = false;
      dialog.addEventListener(
        "close",
        () => {
          cancelled = true;
          play.disabled = false;
        },
        { once: true },
      );
      startSolo(() => {
        if (
          cancelled ||
          !dialog.open ||
          !dialog.contains(play) ||
          !play.isConnected
        )
          return false;
        ui.enterSolo(window, link("solo=1"), () => {
          landing.remove();
          card.menu.dispose();
        });
        return true;
      });
    },
    valid: net.validRoomCode,
    onJoin: (code) => go(`room=${code}`),
  });
  const local = button("EVERYONE AT THIS SCREEN");
  local.onclick = () => go("local");
  card.solo?.after(local);
  card.error.textContent = error;
  const landing = page(audio, card.element).parentElement!;
}
