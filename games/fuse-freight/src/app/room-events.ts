import { createRoundAudio } from "./round-audio.js";
import { requestedRoomSlot } from "fuse-ui";
import { partyResult } from "./party.js";
import { historyReceipts } from "../online/history.js";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { botInput } from "../engine/index.js";
import { seatName } from "../online/names.js";
import { type FreightCallbacks } from "../online/runtime.js";
import { present, type Model } from "./presenter.js";
import { NOT_OPEN, roomFailure } from "fuse-ui/room-session";
import type { GameRoom } from "./depot-room.js";
import {
  social,
  store,
  names,
  party,
  autopilot,
  reportPlay,
  endpoints,
  GAME,
} from "./page-services.js";

export function createRoomEvents(game: GameRoom) {
  const sound = createRoundAudio(game);
  // ---- the runtime ----
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;
  function joinRememberedSeat(next: Model) {
    // The host is seated like anyone else who has a name: opening a room is taking its first seat.
    if (!party && next.askName && remembered && !joinSent) {
      joinSent = true;
      game.network.runtime.command({
        type: "join",
        slot: requestedRoomSlot(game.lobby.nameEntry.form),
        name: remembered,
      });
    }
    if (next.seated) joinSent = false;
  }

  const callbacks: FreightCallbacks = {
    state(frame, roomSettings) {
      const confirmed = game.network.runtime.confirmedFrame();
      const cupResult = party && partyResult(confirmed);
      party?.tick(game.network.runtime, cupResult);
      // A draw may advance the native game while another device is catching up.
      if (party && frame.round > 1)
        return game.paint.render(present(frame, game.access.viewer), frame);
      recordPlay(game, frame, roomSettings, confirmed, !!cupResult);
      game.settings.values = roomSettings;
      const next = present(frame, game.access.viewer);
      game.layout.main.dataset.round = String(frame.round);
      joinRememberedSeat(next);
      game.paint.render(next, frame);
      sound.listen(frame, next);
      driveAutopilot(game);
      game.network.runtime.flush();
      game.layout.main.dataset.driving = String(next.driving);
      game.layout.main.dataset.phase = frame.world?.phase ?? "";
    },
    event() {
      // Everything shown comes from the view: a rollback can change an outcome after its event.
    },
    status(text) {
      const shown = roomFailure(text);
      game.notice.say(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      game.access.viewer.me = id;
      game.access.viewer.host = host;
    },
    kicked() {
      party?.error("You lost your seat in Fuse Freight.");
      game.notice.say("The host removed you from the room", "error");
    },
    ended() {
      closeRoom(game);
    },
  };
  return { callbacks };
}

function driveAutopilot(game: GameRoom) {
  // For smokes and demos: `?autopilot` drives this device's train with the AI's answer, through the same
  // held-controls path a player's keys take.
  const room = autopilot ? game.network.runtime.roomState() : undefined,
    mine = room?.world?.trains.find((t) => t.id === game.access.viewer.me);
  if (room?.world && mine && room.stage === "running")
    game.input.controls.hold("autopilot", botInput(room.world, mine));
}

function closeRoom(game: GameRoom) {
  if (party) return party.error("The Fuse Freight room closed.");
  game.notice.say("Room ended", "error");
  game.layout.over = true;
  game.input.controls.clear();
  game.input.playScreen.destroy();
  for (const part of [
    game.layout.connecting,
    game.lobby.nameEntry.form,
    game.lobby.element,
    game.settings.lobbyRules,
    game.arena.stage,
    game.phone.controller,
  ])
    part.hidden = true;
  game.layout.closed.hidden = false;
  void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
    .then(async (response) => {
      const body = (await response.json()) as { error?: unknown };
      if (roomFailure(String(body.error ?? "")) === NOT_OPEN)
        game.notice.say(NOT_OPEN, "error");
    })
    .catch(() => {
      /* offline: "Room ended" stands */
    });
}
function recordPlay(
  game: GameRoom,
  frame: Parameters<FreightCallbacks["state"]>[0],
  roomSettings: Parameters<FreightCallbacks["state"]>[1],
  confirmed: ReturnType<GameRoom["network"]["runtime"]["confirmedFrame"]>,
  cupResult: boolean,
) {
  if (!game.access.display && !party && confirmed)
    game.records.history.observe(historyReceipts(confirmed), confirmed.logTick);
  observeConfirmedPlay(
    reportPlay,
    frame,
    () => confirmed,
    (frame) => ({
      matchId: frame.matchId,
      roundActive: frame.world?.phase === "play",
      roundEnded: frame.stage === "between" || frame.stage === "over",
      active: frame.stage === "running",
      ended: party ? cupResult : frame.stage === "over",
      round: frame.round,
      playerCount: frame.seats.filter((seat) => !seat.watcher).length,
      botCount: frame.seats.filter((seat) => seat.bot).length,
      seated: frame.seats.some(
        (seat) => seat.id === game.access.viewer.me && !seat.watcher,
      ),
      mode: game.access.solo
        ? "solo"
        : roomSettings.display
          ? "shared"
          : "online",
    }),
  );
}
