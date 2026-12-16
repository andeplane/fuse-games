import { requestedRoomSlot } from "fuse-ui";
import { tickParty } from "./party.js";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { LEVELS, centiseconds } from "../engine/index.js";
import { type Settings, type View } from "../online/game.js";
import { seatName } from "../online/names.js";
import {
  ElastoFuseRuntime,
  type ElastoFuseCallbacks,
} from "../online/runtime.js";
import {
  createDeathWatch,
  createFinishWatch,
  present,
  type Model,
} from "./presenter.js";
import { NOT_OPEN, createBestTimes, roomFailure } from "./session.js";
import type { LiveRoom } from "./room.js";
import type { RoomUI } from "./room-ui.js";

function observePlay(host: LiveRoom, frame: View, roomSettings: Settings) {
  const { viewer, solo, access } = host;
  const { page } = host;
  const { reportPlay } = page;
  const mode = solo ? "solo" : roomSettings.display ? "shared" : "online";
  observeConfirmedPlay(
    reportPlay,
    frame,
    () => access.runtime.confirmedFrame(),
    (frame) => {
      const players =
        frame.stage === "lobby"
          ? frame.seats.filter((seat) => !seat.watcher)
          : frame.roster;
      return {
        matchId: frame.matchId,
        roundActive: frame.world?.phase === "racing",
        roundEnded: frame.world?.phase === "over",
        active: frame.stage === "running" || frame.stage === "between",
        ended: frame.stage === "over",
        playerCount: players.length,
        botCount: 0,
        seated: players.some((player) => player.id === viewer.me),
        mode,
        // A device that opens a tour midway joined a match; it did not start one.
        round: frame.round + 1,
      };
    },
  );

  return mode;
}

function settleBest(
  host: LiveRoom,
  bests: ReturnType<typeof createBestTimes>,
  frame: View,
  world: View["world"],
) {
  const { solo } = host;
  const { page } = host;
  const { names } = page;
  // A solo ride that is over settles its best time once, and keeps saying what the best was before it.
  let bestBefore: number | undefined;
  if (solo && frame.stage === "over" && world) {
    const rider = world.riders[0];
    bestBefore = bests.settle(
      frame.matchId,
      names.best(LEVELS[world.level]?.id ?? ""),
      rider?.status === "finished" ? centiseconds(rider.run) : undefined,
    );
  }

  return bestBefore;
}

function saveProgress(host: LiveRoom, ui: RoomUI, world: View["world"]) {
  const { viewer, solo, access } = host;
  const { page } = host;
  const { social, progression, unlockedLevel } = page;
  const { levelRuns } = ui;
  const finished = access.runtime.finishedRun();
  const signedIn = social.isSignedIn();
  if (finished) {
    levelRuns.offer(finished.race, finished.run, signedIn);
    // A whole local ride is independent of peer timing. Save it before the rider can leave the result.
    progression.record(finished.run.level);
  } else {
    const progressWorld = solo ? world : access.runtime.confirmedFrame()?.world;
    const ownRider = progressWorld?.riders.find(
      (rider) => rider.id === viewer.me,
    );
    if (progressWorld && ownRider?.status === "finished")
      progression.record(progressWorld.level);
  }
  access.runtime.shareProgress(unlockedLevel());
  if (signedIn) levelRuns.signedIn();
}

export function roomCallbacks(
  host: LiveRoom,
  ui: RoomUI,
  render: (next: Model, view: View) => void,
  reportReceipts: (state: ReturnType<ElastoFuseRuntime["roomState"]>) => void,
) {
  const { viewer, sfx, access } = host;
  const { page } = host;
  const { GAME, party, analytics, endpoints, social, store, names } = page;
  const {
    say,
    controls,
    playScreen,
    controller,
    connecting,
    closed,
    lobby,
    nameEntry,
    stage,
  } = ui;
  const finishes = createFinishWatch();
  const deaths = createDeathWatch();
  const bests = createBestTimes(store);
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;
  function joinRememberedSeat(next: Model) {
    // The host is seated like anyone else who has a name: opening a room is taking its first seat.
    if (!party && next.askName && remembered && !joinSent) {
      joinSent = true;
      access.runtime.command({
        type: "join",
        slot: requestedRoomSlot(nameEntry.form),
        name: remembered,
      });
    }
    if (next.seated) joinSent = false;
  }

  const callbacks: ElastoFuseCallbacks = {
    state(frame, roomSettings) {
      const mode = observePlay(host, frame, roomSettings);
      for (const finish of finishes(frame, viewer.me))
        analytics.track("Race Finished", { ...finish, mode });
      access.settings = roomSettings;
      const world = frame.world;
      const bestBefore = settleBest(host, bests, frame, world);
      access.shownMatch = frame.matchId;
      if (party) {
        tickParty(party, access.runtime, frame);
      } else {
        saveProgress(host, ui, world);
      }
      for (const death of deaths(frame, viewer.me))
        analytics.track("Rider Died", { ...death, mode });
      const next = present(frame, viewer, bestBefore);
      joinRememberedSeat(next);
      render(next, frame);
      const state = access.runtime.roomState();
      access.runtime.flush();
      if (!party) reportReceipts(state);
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
      party?.error("You lost your seat in Elasto Fuse.");
      say("The host removed you from the room", "error");
    },
    ended() {
      if (party) return party.error("The Elasto Fuse room closed.");
      say("Room ended", "error");
      access.over = true;
      playScreen.destroy();
      // The frames stop here, so nothing else would let the engine go.
      sfx.engine(0, false, false);
      controls.clear();
      for (const part of [connecting, nameEntry.form, lobby, stage, controller])
        part.hidden = true;
      closed.hidden = false;
      void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
        .then(async (response) => {
          const body = (await response.json()) as { error?: unknown };
          if (roomFailure(String(body.error ?? "")) === NOT_OPEN)
            say(NOT_OPEN, "error");
        })
        .catch(() => {
          /* offline: "Room ended" stands */
        });
    },
  };

  return callbacks;
}
