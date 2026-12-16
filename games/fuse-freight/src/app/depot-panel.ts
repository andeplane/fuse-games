import { createLiveResults, createResultsScreen, el } from "fuse-ui";
import type { GameRoom } from "./depot-room.js";

export function createDepotPanel(game: GameRoom) {
  // The depot: canvas, HUD, banner, scoreboard and the result card on one 16:9 screen.
  const stage = el("section", "", "ff-stage"),
    screen = el("div", "", "ff-screen"),
    canvas = el("canvas", "", "ff-canvas") as HTMLCanvasElement,
    hud = el("div", "", "ff-hud"),
    cardsLeft = el("div", "", "ff-cards"),
    cardsRight = el("div", "", "ff-cards ff-cards-right"),
    clock = el("div", "", "ff-clock"),
    clockValue = el("b", "01:15"),
    callout = el("span", "", "ff-callout"),
    roundLine = el("small", "", "ff-round"),
    banner = el("div", "", "ff-banner"),
    bannerTitle = el("strong"),
    bannerDetail = el("span"),
    board = el("section", "", "ff-board"),
    boardTitle = el("h2"),
    boardRows = el("ol"),
    boardNext = el("p", "", "ff-board-next"),
    note = el("div", "", "ff-note"),
    hint = el("div", "", "ff-hint");
  clock.append(clockValue, callout);
  banner.append(bannerTitle, bannerDetail);
  board.append(el("small", "ROUND OVER"), boardTitle, boardRows, boardNext);
  hint.append(
    el("span", "◀ LEFT", "ff-hint-key"),
    el("span", "The train drives itself", "ff-hint-text"),
    el("span", "RIGHT ▶", "ff-hint-key"),
  );
  hud.append(
    cardsLeft,
    clock,
    cardsRight,
    roundLine,
    banner,
    board,
    note,
    hint,
  );
  // The result: the shared results screen over the page. A phone controller keeps its own card.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: game.records.leaveRoom,
    backText: "Leave",
    onAction: (id) =>
      game.network.runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);
  screen.append(canvas, hud);
  return {
    stage,
    screen,
    results,
    canvas,
    cardsLeft,
    cardsRight,
    clockValue,
    clock,
    callout,
    roundLine,
    banner,
    bannerTitle,
    bannerDetail,
    board,
    boardTitle,
    boardNext,
    boardRows,
    note,
    hint,
    liveResults,
  };
}
