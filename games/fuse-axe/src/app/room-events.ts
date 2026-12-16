import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { type View } from "../online/game.js";
import { seatName } from "../online/names.js";
import { type AxeCallbacks } from "../online/runtime.js";
import { createResultsHistory } from "fuse-ui/results-history";
import { SoloOpening } from "./flow.js";
import { present, type Model } from "./presenter.js";
import { NOT_OPEN, roomFailure } from "./session.js";
import {
  GAME,
  endpoints,
  social,
  store,
  names,
  storedHero,
  reportPlay,
} from "./page-services.js";
import type { RoomPage } from "./room-page.js";
import type { createScreens } from "./room-screens.js";

type History = ReturnType<typeof createResultsHistory>;
type Screens = ReturnType<typeof createScreens>;
function observe(page: RoomPage, frame: View) {
  const { viewer, solo } = page;
  observeConfirmedPlay(
    reportPlay,
    frame,
    () => page.runtime.confirmedFrame(),
    (frame) => ({
      matchId: frame.matchId,
      roundActive:
        frame.stage === "running" &&
        !!frame.world &&
        !frame.world.camp &&
        !frame.world.cleared,
      roundEnded:
        !!frame.world &&
        !frame.world.camp &&
        (frame.world.cleared || frame.stage === "over"),
      active: frame.stage === "running",
      ended: frame.stage === "over",
      round: frame.round,
      playerCount: frame.seats.filter((seat) => !seat.watcher).length,
      botCount: frame.seats.filter((seat) => seat.bot).length,
      seated: frame.seats.some(
        (seat) => seat.id === viewer.me && !seat.watcher,
      ),
      mode: solo ? "solo" : frame.settings.display ? "shared" : "online",
    }),
  );
}
function automaticJoin(page: RoomPage) {
  const { viewer, solo } = page;
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;
  let adopted = false;
  function adopt(frame: View, next: Model) {
    if (solo && !adopted && next.canPick) {
      adopted = true;
      if (next.hero !== storedHero() && page.runtime.pick(storedHero()))
        page.pending.pick(storedHero(), frame.logTick);
    }
  }

  return (frame: View, next: Model) => {
    if (next.askName && remembered && !joinSent && !viewer.host) {
      joinSent = true;
      page.runtime.command({
        type: "join",
        name: remembered,
        avatarId: storedHero(),
      });
    }
    if (next.seated) joinSent = false;
    // Solo seats its player as the default hero: the one this browser picked last is picked for it, once.
    adopt(frame, next);
  };
}
function checkAvailability({ say }: Screens) {
  void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
    .then(async (response) => {
      const body = (await response.json()) as { error?: unknown };
      if (roomFailure(String(body.error ?? "")) === NOT_OPEN)
        say(NOT_OPEN, "error");
    })
    .catch(() => {
      /* offline: "Room ended" stands */
    });
}
export function roomEvents(
  page: RoomPage,
  screens: Screens,
  coarse: MediaQueryList,
  resultsHistory: History,
) {
  const { viewer, solo } = page;
  const { audio, render, main, say } = screens;
  const join = automaticJoin(page);
  // Solo sets out at once; this page opens on the hero picker, so its first frames never show (see `SoloOpening`).
  const opening = solo ? new SoloOpening() : undefined;
  const callbacks: AxeCallbacks = {
    state(frame) {
      const confirmed = page.runtime.confirmedFrame();
      resultsHistory.observe(
        page.runtime.roomState()?.history ?? [],
        confirmed?.logTick ?? -1,
      );
      if (
        opening?.holds(frame, () =>
          page.runtime.command({ type: "action", action: "lobby" }),
        )
      )
        return;

      observe(page, frame);
      viewer.touch = coarse.matches;
      page.ownSeat =
        frame.stage === "lobby"
          ? frame.seats.find((seat) => seat.id === viewer.me && !seat.watcher)
          : undefined;
      const next = present(frame, viewer);
      // The frames shown are what is heard: the cues come from them, never from the simulation. A phone that is only
      // a controller stays quiet; the shared screen plays the room's sound.
      audio.frame(frame, next.screen === "controller");
      main.dataset.audio = audio.state;
      main.dataset.cues = String(audio.heard);
      join(frame, next);
      render(next, frame);
      page.runtime.flush();
    },
    event() {
      // Everything shown comes from the view: a rollback can change an outcome after its event.
    },
    status(text) {
      const shown = roomFailure(text);
      say(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      viewer.me = id;
      viewer.host = host;
    },
    kicked() {
      say("The host removed you from the room", "error");
    },
    ended() {
      screens.end();
      checkAvailability(screens);
    },
  };
  return callbacks;
}
