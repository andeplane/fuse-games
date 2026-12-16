import { createTrainCards } from "./train-cards.js";
import { el } from "fuse-ui";
import { type View } from "../online/game.js";
import { seatColor } from "../render/palette.js";
import { type Model } from "./presenter.js";
import type { GameRoom } from "./depot-room.js";
import { coarse, party, setText } from "./page-services.js";

export function createTrainHud(game: GameRoom) {
  const cards = createTrainCards(game);
  function syncControlsGuide(next: Model, view: View) {
    const touchGuide = coarse() || next.screen === "controller";
    game.bar.menu.update({
      canLobby:
        !party &&
        game.access.viewer.host &&
        view.stage !== "lobby" &&
        !game.access.display,
      canLeave: !party,
      touch: touchGuide,
      spectator: game.access.display || !next.seated,
      display: game.access.display,
    });
    game.bar.roundControls.update({
      round: view.round,
      visible: next.controlsVisible,
      touch: touchGuide,
      spectator: game.access.display || !next.seated,
      display: game.access.display,
    });
    const guideParent =
      next.screen === "controller" ? game.phone.controller : game.arena.screen;
    if (game.bar.roundControls.element.parentElement !== guideParent)
      guideParent.append(game.bar.roundControls.element);
    if (view.stage === "lobby" && game.bar.lobbyConfirm.open)
      game.bar.lobbyConfirm.close();
  }

  function showTrainHud(next: Model, view: View) {
    // HUD.
    // A new round empties every train: that is not a theft.
    const round = `${view.matchId}:${view.round}:${view.world?.seed ?? ""}`;
    cards.beginRound(round);
    cards.renderCards(next.cards);
    setText(game.arena.clockValue, next.time);
    game.arena.clock.classList.toggle("urgent", next.urgent);
    setText(game.arena.callout, next.callout);
    game.arena.callout.hidden = !next.callout;
    setText(game.arena.roundLine, next.round);
    game.arena.banner.hidden = !next.banner;
    if (next.banner) {
      setText(game.arena.bannerTitle, next.banner.title);
      setText(game.arena.bannerDetail, next.banner.detail);
      game.arena.bannerDetail.hidden = !next.banner.detail;
      game.arena.banner.dataset.tone = next.banner.tone;
    }
  }

  function showScoreboard(next: Model) {
    game.arena.board.hidden = !next.board;
    if (next.board) {
      setText(game.arena.boardTitle, next.board.title);
      setText(game.arena.boardNext, next.board.next);
      const key = JSON.stringify(next.board.rows);
      if (game.arena.boardRows.dataset.rows !== key) {
        game.arena.boardRows.dataset.rows = key;
        game.arena.boardRows.replaceChildren(
          ...next.board.rows.map((row) => {
            const item = el("li", "");
            item.style.setProperty("--c", seatColor(row.slot));
            item.append(
              el("b", String(row.place), "ff-board-place"),
              game.notice.icon(row.slot),
              el("span", row.name, "ff-board-name"),
              el("b", String(row.score), "ff-board-score"),
              el("small", row.detail),
            );
            return item;
          }),
        );
      }
    }
  }
  return { syncControlsGuide, showTrainHud, showScoreboard };
}
