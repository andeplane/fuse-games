import { enterSolo } from "fuse-ui";
import { createRoom, validRoomCode } from "fuse-network-fe";
import { createGameMenu, createLandingCard, el } from "fuse-ui";
import { roomFailure, settingsQuery } from "./session.js";
import {
  store,
  names,
  chosenSettings,
  attractIn,
  endpoints,
  GAME,
  withFlags,
  remember,
  muted,
  coarse,
  app,
} from "./page-services.js";
import { GUIDE, header } from "./game-header.js";
import { createSettingsPicker } from "./match-settings.js";

export function landing(room: (solo: boolean) => void): void {
  const shared = el("label", "", "fs-shared"),
    toggle = el("input");
  toggle.type = "checkbox";
  toggle.checked = store.getItem(names.shared) === "1";
  toggle.onchange = () =>
    store.setItem(names.shared, toggle.checked ? "1" : "0");
  shared.append(toggle, el("span", "Shared TV: phones are the controllers"));
  let chosen = chosenSettings();
  const card = createLandingCard({
    background: attractIn,
    title: "FUSE SURGE",
    settingsScope: "room",
    howToPlay: GUIDE,
    tagline:
      "Surges sweep the deck, faster and faster. Jump the low ones, duck the high ones: every hit throws you a step toward the pit. Two to five riders: friends online, on one TV with phones as pads, or bots.",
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
      enterSolo(
        window,
        withFlags(endpoints.appUrl(`?solo=1&${settingsQuery(chosen)}`)),
        () => room(true),
      );
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = withFlags(endpoints.appUrl(`?room=${code}`));
    },
  });
  card.create.after(shared);
  const picker = createSettingsPicker((next) => {
    chosen = next;
    remember(next);
    picker.update(next, true);
  });
  picker.update(chosen, true);
  const rules = el("section", "", "fs-landing-rules");
  rules.append(el("h2", "MATCH", "fui-lobby-title"), picker.element);
  card.menu.addSettings(rules);
  const back = el("a", "← ALL GAMES", "fs-back");
  back.href = import.meta.env.BASE_URL + (muted ? "?mute" : "");
  const menu = createGameMenu(GUIDE);
  menu.update({ canLobby: false, canLeave: false, touch: coarse() });
  app.replaceChildren(header([back, menu.element]), card.element);
}
