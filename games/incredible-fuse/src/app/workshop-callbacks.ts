import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { CAPACITY } from "../game/index.js";
import { FREE_WORKSHOP } from "../game/machine.js";
import type { IncredibleFuseCallbacks } from "./runtime.js";
import { roomFailure } from "./session.js";
import { observePlay } from "./workshop-page.js";
import type { Workshop, WorkshopUI } from "./workshop-ui.js";
import { roleColor, workshopResults } from "./workshop-results.js";

type RoomFrame = Parameters<IncredibleFuseCallbacks["state"]>[0];
interface Presentation {
  frame: RoomFrame;
  mine: RoomFrame["players"][number] | undefined;
  canManage: boolean;
  waiting: boolean;
  playing: boolean;
}

function recordPlay(
  room: Workshop,
  frame: RoomFrame,
  nextSettings: Parameters<IncredibleFuseCallbacks["state"]>[1],
) {
  const { display, solo } = room;
  observeConfirmedPlay(
    observePlay,
    frame,
    () => room.runtime.confirmedFrame(),
    (view) => {
      const seated =
        !display && view.players.some((player) => player.id === room.me);
      return {
        matchId: view.matchId,
        round: view.round,
        roundActive: seated && view.phase === "running",
        roundEnded: seated && view.phase === "over",
        active: seated && view.phase === "running",
        ended: seated && view.phase === "over",
        playerCount: view.players.length,
        botCount: 0,
        seated,
        mode: solo ? "solo" : nextSettings.display ? "shared" : "online",
      };
    },
  );
}

function showRoomScreen(
  { display }: Workshop,
  { main, lobby, stage, playScreen, save }: WorkshopUI,
  { frame, waiting, playing }: Presentation,
) {
  main.dataset.phase = frame.phase;
  if (lobby.hidden === waiting) lobby.hidden = !waiting;
  stage.hidden = waiting;
  playScreen.update(playing && !display);
  save.hidden = !playing || frame.machine.puzzle !== FREE_WORKSHOP;
}

function showNameEntry(
  room: Workshop,
  { name }: WorkshopUI,
  { frame, mine, waiting, playing }: Presentation,
) {
  const { display } = room;
  const needsSeat =
    Boolean(room.me) &&
    !display &&
    !mine &&
    (waiting ||
      (playing &&
        frame.players.length < CAPACITY &&
        !frame.watchers.some((watcher) => watcher.id === room.me)));
  if (name.form.hidden === needsSeat) name.form.hidden = !needsSeat;
}

function updatePuzzleChoice(
  room: Workshop,
  { start, shared, choice }: WorkshopUI,
  { frame, canManage, waiting }: Presentation,
) {
  const { solo } = room;
  start.hidden = !canManage;
  start.disabled = !waiting || !frame.players.some((p) => p.connected);
  const action =
    room.settings.puzzleIndex === FREE_WORKSHOP
      ? "Open workshop"
      : "Start puzzle";
  if (start.textContent !== action) start.textContent = action;
  shared.update(room.settings.display, canManage && !solo && waiting);
  choice.select.disabled = !canManage;
  if (choice.select.value !== String(room.settings.puzzleIndex))
    choice.update(room.settings.puzzleIndex);
}

function showRoster({ roster }: WorkshopUI, frame: RoomFrame) {
  roster.update(
    frame.players.map((p) => ({
      id: p.id,
      slot: p.slot,
      name: p.name,
      avatar: p.avatarId,
      host: p.id === frame.managerId,
      ready: p.connected,
      status: p.connected ? "Ready" : "Offline",
      color: roleColor(p.slot),
    })),
  );
}

function showWorkshop(
  room: Workshop,
  ui: WorkshopUI,
  presentation: Presentation,
) {
  const { display } = room;
  const { menu, bench } = ui;
  const { frame, waiting, canManage, mine } = presentation;
  showRoomScreen(room, ui, presentation);
  showNameEntry(room, ui, presentation);
  updatePuzzleChoice(room, ui, presentation);
  menu.update({
    canLobby: canManage && !waiting,
    display,
    spectator: !mine,
    touch: window.matchMedia("(pointer:coarse)").matches,
  });
  if (waiting) showRoster(ui, frame);
  if (!waiting)
    bench.update(frame.machine, !display && Boolean(mine?.connected));
  bench.element.inert = frame.phase === "over";
}

export function workshopCallbacks(room: Workshop, ui: WorkshopUI) {
  const { playScreen, status, live } = ui;
  const outcome = workshopResults(room, ui);
  const callbacks: IncredibleFuseCallbacks = {
    ready(id) {
      room.me = id;
    },
    state(frame, nextSettings) {
      const waiting = frame.phase === "lobby";
      const playing = frame.phase === "running";
      const canManage = !room.display && room.runtime.managing;
      room.settings = nextSettings;
      const mine = frame.players.find((player) => player.id === room.me);
      room.ownSeat = waiting ? mine : undefined;
      recordPlay(room, frame, nextSettings);
      showWorkshop(room, ui, { frame, mine, waiting, playing, canManage });
      outcome.update(frame, canManage);
      outcome.reportResults();
    },
    status(message) {
      const text = roomFailure(message);
      const tone = text === message ? "info" : "error";
      status.show(text, tone);
      live.show(text, tone);
    },
    event() {},
    ended() {
      playScreen.destroy();
      live.show("Room ended", "error");
      status.show("Room ended", "error");
    },
  };
  return { callbacks, cancelCelebration: outcome.cancel };
}
