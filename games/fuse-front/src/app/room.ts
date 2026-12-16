import {
  createGameMenu,
  createLiveResults,
  createResultsScreen,
  el,
} from "fuse-ui";
import type { Frame } from "fuse-netcode";
import { DRAW, teamOf } from "../engine/index.js";
import type { View } from "../online/game.js";
import type { FrontRuntime } from "../online/runtime.js";
import { FRONT_GUIDE } from "./hud-state.js";
import { TEAMS, slotsOf } from "./model.js";
import { app, link, audio, header } from "./page.js";
import { connectRoom } from "./connection.js";
import { createBoard, syncHero } from "./board.js";
import { Lobby } from "./lobby.js";
import { startFrames } from "./frames.js";
import { bindControls } from "./controls.js";
import { trackMatch } from "./results.js";

function playMusic(runtime: FrontRuntime, view: Frame<View>, inLobby: boolean) {
  // The music: the lobby's theme, the match's moods, then its outro (a watcher hears the winner's, a draw a defeat).
  const seat = runtime.slot();
  const won =
    view.winner !== DRAW && (seat < 0 || teamOf(seat) === view.winner);
  audio.scene(
    inLobby
      ? { kind: "menu" }
      : view.stage === "over"
        ? { kind: "over", won }
        : { kind: "match", step: view.world?.step ?? 0 },
  );
}

function updateHint(hint: HTMLElement, view: Frame<View>, slot: number) {
  const countdown = Math.max(0, Math.ceil((view.startAt - view.logTick) / 20));
  const text = countdown
    ? `Starting in ${countdown}…`
    : slot >= 0
      ? `${TEAMS[slot % 2]} · right-click: move, or attack an enemy · A then click: attack-move · Shift + click queues · Q W E R: cast or aim, then click · 1–6 items · B shop · hold \` score · Esc cancels · Space or F follows · Z/X zoom · Home fort · Tab fight · right-click the minimap to move`
      : "Watching";
  if (hint.textContent !== text) hint.textContent = text;
}

export function room(
  code: string,
  token: string | undefined,
  display: boolean,
): () => void {
  const status = el("p", "Connecting…", "ff-status");
  let detached = false;
  status.setAttribute("role", "status");
  const lobby = el("section", "", "ff-lobby");
  const leave = () =>
    resultsHistory.close(
      () => ({
        receipts: runtime.roomState()?.history ?? [],
        confirmedTick: runtime.confirmedFrame()?.logTick ?? -1,
      }),
      () => {
        runtime.stop();
        location.href = link();
      },
    );
  // The result: the shared results screen over the page.
  const results = createResultsScreen({
    document,
    // The screen covers the page's header: whoever is not the host still has a way out of the room.
    onBack: leave,
    backText: "Leave",
    onAction: (id) =>
      runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);
  const board = createBoard(
    () => runtime,
    () => frames.resized(),
  );
  const { field, hud, play, hint, playScreen, stopPlaytestCapture } = board;
  // The shared game menu, as in every game: the host's Back to lobby during a match and everyone's Main menu.
  const gameMenu = createGameMenu({
    ...FRONT_GUIDE,
    onLobby: () => runtime.command({ type: "action", action: "lobby" }),
    onLeave: leave,
  });
  gameMenu.update({ canLobby: false });
  app.replaceChildren(
    header([gameMenu.element]),
    status,
    lobby,
    play,
    results.element,
  );
  const online = token !== undefined;
  const runtime: FrontRuntime = connectRoom({
    code,
    token,
    display,
    board,
    status,
    show,
    detached: () => detached,
  });
  const seats = new Lobby({ code, display, lobby, status, online, runtime });
  let wasLobby = true;
  const { recordPlay, resultsHistory, finish } = trackMatch({
    runtime,
    code,
    token,
    online,
    display,
    liveResults,
    hud,
  });
  function showRoomScreen(view: Frame<View>, inLobby: boolean) {
    gameMenu.update({
      canLobby: (runtime.creator || runtime.solo) && !display && !inLobby,
      touch: matchMedia("(pointer: coarse)").matches,
      spectator: display || runtime.slot() < 0,
      display,
    });
    // The room's line is at the room's foot; in a match it is the line under the page's header again.
    if (!inLobby && status.parentElement !== app) lobby.before(status);
    if (inLobby && !wasLobby) seats.invalidate();
    lobby.hidden = !inLobby;
    seats.setActive(inLobby);
    play.hidden = inLobby;
    // A phone drops the page header in a match, so the board gets the height (`style.css`).
    app.classList.toggle("ff-in-match", !inLobby);
    playScreen.update(!inLobby && view.stage !== "over" && !display);
    if (!inLobby && wasLobby) hud.unfold(false);
    wasLobby = inLobby;
  }

  function show(view: Frame<View>): void {
    recordPlay(view);
    const inLobby = view.stage === "lobby";
    showRoomScreen(view, inLobby);
    playMusic(runtime, view, inLobby);
    if (view.stage !== "over") liveResults.clear();
    if (inLobby) {
      seats.sync(view);
      return;
    }
    const world = view.world!;
    const slot = runtime.slot();
    const slots = slotsOf(view, runtime.self);
    syncHero(board, world, slot, slots);
    updateHint(hint, view, slot);
    if (view.stage !== "over") return;
    finish(view, world, slot, slots);
  }
  const frames = startFrames(board, runtime);
  const controls = bindControls(board, runtime, results);
  runtime.start();
  return () => {
    detached = true;
    stopPlaytestCapture();
    controls.stopPlaytestInput();
    frames.stop();
    playScreen.destroy();
    frames.detach();
    controls.detach();
    resultsHistory.close(
      () => ({
        receipts: runtime.roomState()?.history ?? [],
        confirmedTick: runtime.confirmedFrame()?.logTick ?? -1,
      }),
      () => runtime.stop(),
    );
    field.dispose();
  };
}
