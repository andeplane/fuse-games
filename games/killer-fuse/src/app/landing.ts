import { createRoom, validRoomCode } from "fuse-network-fe";
import { createLandingCard, el, enterSolo } from "fuse-ui";
import { LESSONS, bestTime } from "./tutorial.js";
import { roomFailure } from "./session.js";
import {
  store,
  withFlags,
  endpoints,
  ART_URL,
  GAME,
  names,
  app,
} from "./page-services.js";
import { guideNodes } from "./play-guide.js";
import { header } from "./page-bar.js";

/** The solo tutorial's lessons, each with its best time on this device. */
function tutorialList(): HTMLElement {
  const box = el("section", "", "kf-tutorial"),
    list = el("ol", "", "kf-tutorial-list");
  for (const lesson of LESSONS) {
    const item = el("li"),
      link = el("a", lesson.title, "fui-button kf-tutorial-link"),
      best = bestTime(store, lesson.id);
    link.href = withFlags(endpoints.appUrl(`?solo=1&tutorial=${lesson.id}`));
    item.append(
      link,
      el("span", best === undefined ? "not done yet" : `best ${best} s`),
    );
    list.append(item);
  }
  box.append(
    el("h2", "TUTORIAL", "kf-tutorial-title"),
    el("p", "Short solo lessons against easy bots.", "kf-how-goal"),
    list,
  );
  return box;
}

/** The silent bot-against-bot demo behind the main menu and the lobby; it is loaded only when one is shown. */
export const demoBackground = async (host: HTMLElement, signal: AbortSignal) =>
  (await import("./attract.js")).createAttract(host, ART_URL, signal);

export function landing(room: (solo: boolean) => void): void {
  const card = createLandingCard({
    background: demoBackground,
    title: "KILLER FUSE",
    howToPlay: guideNodes(),
    tagline:
      "Three against three in one arena. Kill the Queen, fill the hive or ride the snail home. Bots play every empty seat.",
    soloText: "PLAY SOLO WITH BOTS",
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
      enterSolo(window, withFlags(endpoints.appUrl("?solo=1")), () =>
        room(true),
      );
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = withFlags(endpoints.appUrl(`?room=${code}`));
    },
  });
  // Join by code, PLAY SOLO WITH BOTS and the tutorial stay together behind the menu's secondary action.
  card.create.parentElement!.after(tutorialList());
  const back = el("a", "← FUSE RIDERS", "kf-back");
  back.href = import.meta.env.BASE_URL;
  // The shared menu is the page: it fills the window so the demo behind it does too.
  app.replaceChildren(header([back]), card.element);
  // `#how-to-play` in the address still opens the guide, now the menu's own dialog.
  if (location.hash === "#how-to-play")
    queueMicrotask(() => {
      for (const entry of card.menu.element.querySelectorAll("button"))
        if (entry.textContent === "How to play") entry.click();
    });
}
