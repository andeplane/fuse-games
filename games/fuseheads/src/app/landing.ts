import { button, createLandingCard, el } from "fuse-ui";
import { createRoom, validRoomCode } from "fuse-network-fe";
import { controls, coopControls, goal, touchControls } from "./controls.js";
import { roomFailure } from "./session.js";
import {
  GAME,
  endpoints,
  store,
  names,
  app,
  readSave,
  link,
  packPicker,
  header,
  startSolo,
} from "./page.js";

export function landing(play: () => void): void {
  const pack = packPicker();
  const players = el("select");
  players.add(new Option("One player", "1"));
  players.add(new Option("Two on one keyboard", "2"));
  const count = el("label", "Players ", "fuseheads-choice");
  count.append(players);
  const saved = readSave();
  const loadButton = button(
    saved ? "Continue · Level " + saved.nextLevel : "Continue",
  );
  loadButton.onclick = () => {
    startSolo({ solo: "1", continue: "1" }, play);
  };
  const card = createLandingCard({
    howToPlay: () => ({
      goal,
      controls: players.value === "2" ? coopControls : controls,
      touchControls,
    }),
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSEHEADS",
    tagline: "Bonk the platforms. Kick the pests. Save the underworld.",
    soloText: "START GAME",
    soloInBar: true,
    soloActions: saved ? [loadButton] : [],
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      location.href = link({ room: room.code });
    },
    onSolo: () => {
      startSolo(
        {
          solo: "1",
          pack: pack.select.value,
          players: players.value,
        },
        play,
      );
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = link({ room: code });
    },
  });
  card.soloDetails.append(count, pack.label);
  const back = el("a", "All games", "fuseheads-back");
  back.href = import.meta.env.BASE_URL;
  app.replaceChildren(header([back]), card.element);
}
