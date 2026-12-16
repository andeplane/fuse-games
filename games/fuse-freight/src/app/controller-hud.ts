import { type View } from "../online/game.js";
import { seatColor } from "../render/palette.js";
import { resultBar, resultReport } from "./result-report.js";
import { type Model } from "./presenter.js";
import type { GameRoom } from "./depot-room.js";
import { setText, coarse, social } from "./page-services.js";

export function showSteeringControls(game: GameRoom, next: Model, view: View) {
  setText(game.arena.note, next.note);
  game.arena.note.hidden = !next.note;
  game.arena.hint.hidden =
    !(next.driving || view.world?.phase === "countdown") || game.access.display;
  // Touch buttons: on touch screens, while this device drives.
  game.input.touch.hidden = !(coarse() && next.driving && !game.access.display);
}

export function showPhoneController(game: GameRoom, next: Model) {
  // The phone controller.
  const mine = next.cards.find((c) => c.you);
  if (mine) {
    game.phone.controller.style.setProperty("--c", seatColor(mine.slot));
    if (game.phone.controllerIcon.dataset.slot !== String(mine.slot)) {
      game.phone.controllerIcon.dataset.slot = String(mine.slot);
      game.phone.controllerIcon.replaceChildren(game.notice.icon(mine.slot));
    }
    setText(game.phone.controllerName, `${mine.tag} · ${mine.name}`);
    setText(
      game.phone.controllerState,
      next.banner?.title ??
        (next.board
          ? next.board.next
          : mine.state === "out"
            ? "NEXT ROUND"
            : `${mine.score} DELIVERED${mine.carrying ? ` · +${mine.carrying}` : ""}${mine.full ? " · FULL" : ""}`),
    );
  }
  game.phone.controllerResult.hidden = !next.result;
  game.phone.controllerBody.hidden = !!next.result;
  if (next.result) {
    setText(game.phone.controllerResultTitle, next.result.title);
    setText(game.phone.controllerResultWaiting, next.result.waiting);
    game.phone.controllerResultWaiting.hidden = !next.result.waiting;
    game.phone.controllerResultActions.hidden = !next.result.host;
  }
}

export function showRoundResults(game: GameRoom, next: Model) {
  // Result.
  const result = next.result;
  game.arena.liveResults.render(
    next.screen === "controller" ? undefined : result,
    {
      friends: social.friends,
      report: (result, friend) =>
        resultReport(result, { color: seatColor, friend }),
      bar: resultBar,
    },
  );
}
