import { createRoom, validRoomCode } from "fuse-network-fe";
import { createLandingCard, enterSolo } from "fuse-ui";
import { roomFailure } from "fuse-ui/room-session";
import { battleGuide, drivingGuide } from "./driving-guide.js";
import {
  stadiumTheme,
  endpoints,
  GAME,
  store,
  names,
  gameLink,
  app,
} from "./page-services.js";
import { header } from "./page-header.js";

export function landing(room: (solo: boolean) => void): void {
  const card = createLandingCard({
    howToPlay: {
      ...battleGuide,
      goal:
        drivingGuide.goal +
        " In Battle, drop a timed firebomb or activate a shield. Drive through an item crate to refill.",
    },
    background: async (host, signal) =>
      (await import("./attract.js")).createAttract(
        host,
        signal,
        () => stadiumTheme,
      ),
    title: "FUSE DRIVERS",
    tagline:
      "Choose your course and race a series against computer drivers or friends. Up to five drivers share the grid.",
    soloText: "RACE THE CPU",
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      location.href = gameLink(`?room=${room.code}`);
    },
    onSolo: () => {
      enterSolo(window, gameLink("?solo=1"), () => room(true));
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = gameLink(`?room=${code}`);
    },
  });
  app.replaceChildren(header(), card.element);
}
