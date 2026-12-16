import { enterSolo, createGameMenu, createLandingCard, el } from "fuse-ui";
import { createRoom, validRoomCode } from "fuse-network-fe";
import { roomFailure } from "fuse-ui/room-session";
import type { Page } from "./page.js";
import {
  GUIDE,
  createScoringPicker,
  createModePicker,
  createBotPicker,
} from "./choices.js";

const coarse = () => matchMedia("(pointer: coarse)").matches;
export function landing(page: Page, openSolo: () => void): void {
  const {
    store,
    scoringKey,
    botKey,
    formatKey,
    app,
    withFlags,
    muted,
    endpoints,
    names,
    chosenScoring,
    chosenFormat,
    chosenBot,
    header,
    GAME,
  } = page;
  const solo = () =>
    withFlags(
      endpoints.appUrl(
        `?solo=1&scoring=${chosenScoring()}&bot=${chosenBot()}${chosenFormat() !== "1v1" ? `&mode=${chosenFormat()}` : ""}`,
      ),
    );
  const card = createLandingCard({
    settingsScope: "room",
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSE VOLLEY",
    howToPlay: GUIDE,
    tagline:
      "Jelly blobs, one ball, one net. Bounce the ball over to the other side and keep it off your own sand: three touches a side at most. Play one on one, two on two, three on three, or three teams of two as king of the court: friends online, on one TV with phones as pads, or bots.",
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
      enterSolo(window, solo(), (params) => {
        page.enterSolo(params);
        openSolo();
      });
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = withFlags(endpoints.appUrl(`?room=${code}`));
    },
  });
  const scoring = createScoringPicker((id) => {
    store.setItem(scoringKey, id);
    scoring.update(id, true);
  });
  scoring.update(chosenScoring(), true);
  const bots = createBotPicker((level) => {
    store.setItem(botKey, String(level));
    bots.update(level, true);
  });
  bots.update(chosenBot(), true);
  const modes = createModePicker((format) => {
    store.setItem(formatKey, format);
    modes.update(format, true);
  });
  modes.update(chosenFormat(), true);
  const rules = el("section", "", "fv-landing-rules");
  rules.append(
    el("h2", "PLAYERS", "fui-lobby-title"),
    modes.element,
    el("h2", "SCORING", "fui-lobby-title"),
    scoring.element,
    el("h2", "SOLO BOT", "fui-lobby-title"),
    bots.element,
  );
  card.menu.addSettings(rules);
  const back = el("a", "All games", "fv-back");
  back.href = import.meta.env.BASE_URL + (muted ? "?mute" : "");
  const menu = createGameMenu(GUIDE);
  menu.update({ canLobby: false, canLeave: false, touch: coarse() });
  app.replaceChildren(header([back, menu.element]), card.element);
}
