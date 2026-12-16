import { partyResult } from "./party.js";
import { historyReceipts } from "../online/history.js";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { botInput, type Settings } from "../engine/index.js";
import { type View } from "../online/game.js";
import { seatName } from "../online/names.js";
import { ChopperRuntime, type ChopperCallbacks } from "../online/runtime.js";
import { present, type Model } from "./presenter.js";
import { NOT_OPEN, roomFailure } from "fuse-ui/room-session";
import type { FlightRoom } from "./room.js";
import type { FlightUI } from "./room-ui.js";

function reportFrame(
  host: FlightRoom,
  frame: Parameters<ChopperCallbacks["state"]>[0],
  roomSettings: Settings,
  {
    confirmed,
    cupFinished,
  }: {
    confirmed: ReturnType<ChopperRuntime["confirmedFrame"]>;
    cupFinished: boolean;
  },
) {
  const { page, display, solo, viewer, history } = host;
  const { party, reportPlay } = page;
  if (!display && !party && confirmed)
    history.observe(historyReceipts(confirmed), confirmed.logTick);
  observeConfirmedPlay(
    reportPlay,
    frame,
    () => confirmed,
    (frame) => ({
      matchId: frame.matchId,
      roundActive: frame.world?.phase === "play",
      roundEnded: frame.stage === "between" || frame.stage === "over",
      active: frame.stage === "running",
      ended: party ? cupFinished : frame.stage === "over",
      round: frame.round,
      playerCount: frame.seats.filter((seat) => !seat.watcher).length,
      botCount: frame.seats.filter((seat) => seat.bot).length,
      seated: frame.seats.some(
        (seat) => seat.id === viewer.me && !seat.watcher,
      ),
      mode: solo ? "solo" : roomSettings.display ? "shared" : "online",
    }),
  );
}
function seatWatcher(host: FlightRoom) {
  const { page, access } = host;
  const { party, social, store, names, chosenAvatar } = page;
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
        name: remembered,
        avatarId: chosenAvatar(),
      });
    }
    if (next.seated) joinSent = false;
  }

  return joinRememberedSeat;
}
export function roomCallbacks(
  host: FlightRoom,
  ui: FlightUI,
  render: (next: Model, view: View) => void,
  listen: (view: View, next: Model) => void,
) {
  const { page, access, viewer } = host;
  const { GAME, party, endpoints, autopilot } = page;
  const {
    say,
    connecting,
    closed,
    main,
    lobby,
    nameEntry,
    stage,
    controls,
    playScreen,
    controller,
  } = ui;
  const joinRememberedSeat = seatWatcher(host);
  function driveAutopilot() {
    // For smokes and demos: `?autopilot` flies this device's chopper with the AI's answer, through the same
    // held-controls path a player's keys take.
    const room = autopilot ? access.runtime.roomState() : undefined,
      mine = room?.world?.choppers.find((c) => c.id === viewer.me);
    if (room?.world && mine && room.stage === "running")
      controls.hold("autopilot", botInput(room.world, mine));
  }

  const callbacks: ChopperCallbacks = {
    state(frame, roomSettings) {
      const confirmed = access.runtime.confirmedFrame();
      const cupResult = party && partyResult(confirmed);
      party?.tick(access.runtime, cupResult);
      // A draw may advance the native game while another device is catching up.
      if (party && frame.round > 1)
        return render(present(frame, viewer), frame);
      reportFrame(host, frame, roomSettings, {
        confirmed,
        cupFinished: !!cupResult,
      });
      access.settings = roomSettings;
      const next = present(frame, viewer);
      main.dataset.round = String(frame.round);
      joinRememberedSeat(next);
      render(next, frame);
      listen(frame, next);
      driveAutopilot();
      access.runtime.flush();
      main.dataset.flying = String(next.flying);
      main.dataset.phase = frame.world?.phase ?? "";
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
      party?.error("You lost your seat in Fuse Choppers.");
      say("The host removed you from the room", "error");
    },
    ended() {
      if (party) return party.error("The Fuse Choppers room closed.");
      say("Room ended", "error");
      access.over = true;
      controls.clear();
      playScreen.destroy();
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
