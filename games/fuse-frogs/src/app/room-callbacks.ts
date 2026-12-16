import { requestedRoomSlot } from "fuse-ui";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { seatName, type FuseFrogsSettings } from "../game/index.js";
import { presentFrogs, type FrogsModel } from "./presenter.js";
import { type FuseFrogsCallbacks } from "./runtime.js";
import { NOT_OPEN, roomFailure } from "fuse-ui/room-session";
import {
  GAME,
  reportPlay,
  endpoints,
  social,
  store,
  names,
  COLORS,
  coarse,
} from "./page.js";
import type { FrogRoom, RoomUI } from "./room-ui.js";
import type { RunScreen } from "./run-screen.js";

type NextFrame = Parameters<FuseFrogsCallbacks["state"]>[0];
function recordPlay(
  access: FrogRoom,
  next: NextFrame,
  settings: FuseFrogsSettings,
) {
  const { solo, display, viewer } = access;
  observeConfirmedPlay(
    reportPlay,
    next,
    () => access.runtime.confirmedFrame(),
    (view) => ({
      matchId: view.matchId,
      // One run is the round and the match. The countdown is not play; the TV and watchers are not seated.
      round: 1,
      roundActive: view.phase === "running" && !view.countdown,
      roundEnded: view.phase === "over",
      active: view.phase === "running",
      ended: view.phase === "over",
      playerCount: view.players.filter((seat) => seat.playing).length,
      botCount: view.players.filter((seat) => seat.bot && seat.playing).length,
      seated:
        !display &&
        view.players.some((seat) => seat.id === viewer.me && seat.playing),
      mode: solo ? "solo" : settings.display ? "shared" : "online",
    }),
  );
}

function showLobby(
  access: FrogRoom,
  ui: RoomUI,
  model: FrogsModel,
  next: NextFrame,
) {
  const { viewer, solo, display } = access;
  const { lobby, nameEntry, roster, addBot, start, lobbyNote, sharedTv } = ui;
  // Lobby.
  lobby.hidden = model.screen !== "lobby";
  nameEntry.form.hidden = !model.askName;
  roster.update(
    model.lobby.members.map((member) => ({
      ...member,
      removableBot: model.lobby.removable.includes(member.id),
      host: member.id === next.managerId,
      color: COLORS[(member.slot ?? 0) % COLORS.length]!,
    })),
  );
  addBot.hidden = !model.lobby.canAddBot;
  start.hidden = !model.lobby.showStart;
  start.disabled = !model.lobby.canStart;
  lobbyNote.textContent = model.lobby.note;
  lobbyNote.hidden = !model.lobby.note;
  sharedTv.update(
    viewer.shared,
    viewer.host && !display && !solo && model.screen === "lobby",
  );
}
export function roomCallbacks(
  access: FrogRoom,
  ui: RoomUI,
  screen: RunScreen,
  reportReceipts: (room: ReturnType<FrogRoom["runtime"]["roomState"]>) => void,
) {
  const { viewer, display, solo } = access;
  const { menu, main, nameEntry, say, status, live, playScreen } = ui;
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;
  const callbacks: FuseFrogsCallbacks = {
    state(next, settings) {
      recordPlay(access, next, settings);
      viewer.shared = settings.display;
      access.settings = settings;
      screen.frame = next;
      const model = presentFrogs(next, viewer, undefined, next.nowMs);
      ui.rememberSeat(
        next.phase === "lobby"
          ? next.players.find((seat) => seat.id === viewer.me)
          : undefined,
      );
      menu.update({
        canLobby: viewer.host && !display && !solo && next.phase !== "lobby",
        display,
        touch: viewer.shared || coarse(),
        spectator: display || !model.seated,
      });
      // For the browser smoke and the stylesheet.
      main.dataset.phase = next.phase;
      // A page that loads into a room with a name remembered from before joins under it once; a name typed on this
      // page joins only through JOIN.
      if (model.askName && remembered && !joinSent) {
        joinSent = true;
        access.runtime.command({
          type: "join",
          slot: requestedRoomSlot(nameEntry.form),
          name: remembered,
        });
      }
      if (model.seated) joinSent = false;
      showLobby(access, ui, model, next);
      screen.draw();
      reportReceipts(access.runtime.roomState());
    },
    event() {
      // Everything shown comes from the view: a rollback can undo a flip after its event was emitted.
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
      screen.closed = true;
      playScreen.destroy();
      document.documentElement.classList.remove("frogs-live");
      say("Room ended", "error", true);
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
