import { requestedRoomSlot } from "fuse-ui";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { seatName } from "../game/index.js";
import { presentTable } from "./presenter.js";
import { type DiceCallbacks } from "./runtime.js";
import { NOT_OPEN, roomFailure } from "fuse-ui/room-session";
import { GAME, reportPlay, endpoints, social, store, names } from "./page.js";
import type { RoomUI, TableRoom } from "./room-ui.js";
import { render } from "./room-display.js";

function recordPlay(
  room: TableRoom,
  frame: Parameters<DiceCallbacks["state"]>[0],
  settings: Parameters<DiceCallbacks["state"]>[1],
) {
  const { viewer, solo } = room;
  observeConfirmedPlay(
    reportPlay,
    frame,
    () => room.runtime.confirmedFrame(),
    (frame) => ({
      matchId: frame.matchId,
      roundActive: frame.phase === "running",
      roundEnded: frame.phase === "between" || frame.phase === "over",
      active: frame.phase === "running",
      ended: frame.phase === "over",
      round: frame.round,
      playerCount: frame.players.length,
      botCount: frame.players.filter((seat) => seat.bot).length,
      seated: frame.players.some((seat) => seat.id === viewer.me),
      mode: solo ? "solo" : settings.display ? "shared" : "online",
    }),
  );
}

export function tableCallbacks(
  room: TableRoom,
  ui: RoomUI,
  reportReceipts: (room: ReturnType<TableRoom["runtime"]["roomState"]>) => void,
) {
  const { viewer, display, code } = room;
  const {
    menu,
    toast,
    nameEntry,
    main,
    live,
    status,
    playScreen,
    roundControls,
    showRoundControls,
    say,
  } = ui;
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let lastDie = "",
    joinSent = false;
  const callbacks: DiceCallbacks = {
    state(frame, settings) {
      recordPlay(room, frame, settings);
      viewer.shared = settings.display;
      room.settings = settings;
      const model = presentTable(frame, viewer);
      ui.rememberSeat(
        frame.phase === "lobby"
          ? frame.players.find((seat) => seat.id === viewer.me)
          : undefined,
      );
      const state = room.runtime.roomState();
      const touch =
        viewer.shared || window.matchMedia("(pointer: coarse)").matches;
      menu.update({
        canLobby: viewer.host && !display && frame.phase !== "lobby",
        display,
        touch,
        spectator: display || !model.seated,
      });
      roundControls.update({
        round: `${state?.matchId ?? code}:${frame.round}`,
        visible: showRoundControls(frame, state?.matchId),
        display,
        touch,
        spectator: display || !model.seated,
      });
      // For the browser smoke (scripts/dice-smoke.ts) and the stylesheet.
      main.dataset.phase = frame.phase;
      main.dataset.round = String(frame.round);
      if (model.die && model.die.key !== lastDie && model.die.bust)
        toast.flash(`${model.die.by} rolled a 1: BUST!`, "warn");
      lastDie = model.die?.key ?? "";
      // A page that loads into a room with a name remembered from before (a reload frees a lobby seat) joins under it
      // once; a name typed on this page joins only through JOIN.
      // The host is seated like anyone else who has a name: opening a room is taking its first seat.
      if (model.askName && remembered && !joinSent) {
        joinSent = true;
        room.runtime.command({
          type: "join",
          slot: requestedRoomSlot(nameEntry.form),
          name: remembered,
        });
      }
      if (model.seated) joinSent = false;
      render(room, ui, model, frame.managerId);
      reportReceipts(state);
    },
    event() {
      // Everything shown comes from the view: a rollback can change a roll after its event was emitted.
    },
    status(text) {
      const shown = roomFailure(text);
      say(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      viewer.me = id;
      viewer.host = host;
    },
    ended() {
      playScreen.destroy();
      say("Room ended", "error", true);
      // A service that does not host this game closes the socket the same way: its game routes say which it was.
      void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
        .then(async (response) => {
          const body = (await response.json()) as { error?: unknown };
          const text = roomFailure(String(body.error ?? ""));
          if (text === NOT_OPEN) {
            status.show(text, "error");
            live.show(text, "error");
          }
        })
        .catch(() => {
          /* offline: "Room ended" stands */
        });
    },
  };

  return callbacks;
}
