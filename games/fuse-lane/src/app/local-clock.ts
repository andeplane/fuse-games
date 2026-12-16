import type { FuseLaneView } from "../game/index.js";
import { setPhoneGamePlaying } from "fuse-ui/embedded";
import { LocalRuntime } from "./local-runtime.js";
import { present } from "./presenter.js";
import { markToured } from "./tour.js";
import { advance, checklistModel, saveChecklist } from "./checklist.js";
import type { LocalSession } from "./local-session.js";
import { reportPlay, store, localDeps } from "./page-services.js";

function turnModel(game: LocalSession, view: FuseLaneView) {
  const model = present(view, game.controls.viewer);
  // Whoever plays on this device now ticks off their own "Getting started" steps.
  const who =
    view.current || view.players.find((player) => !player.bot)?.id || "";
  const me = view.players.find((player) => player.id === who)?.state;
  if (model.hud && me) {
    if (advance(game.controls.checks, who, me))
      saveChecklist(store, game.controls.checks);
    model.checklist = checklistModel(game.controls.checks, who, me);
  }
  return model;
}
function syncPause(game: LocalSession, view: FuseLaneView, hasHud: boolean) {
  const { runtime } = game.clock;
  if (game.tour.owed && hasHud && view.part === "week" && !game.resumed) {
    game.tour.owed = false;
    runtime.setPaused(true);
    game.tour.showTour(view, () => {
      markToured(store);
      runtime.setPaused(false);
    });
  }
  game.tour.showPaused();
  game.controls.pause.classList.toggle("on", runtime.paused);
  game.controls.pause.setAttribute(
    "aria-label",
    runtime.paused ? "Resume the clock" : "Pause the clock",
  );
  game.controls.pause.hidden = view.phase !== "running";
}
export function createLocalClock(game: LocalSession) {
  const runtime = new LocalRuntime(
    game.match,
    (view) => {
      reportPlay({
        matchId: game.match.room.matchId,
        roundActive: view.phase === "running",
        roundEnded: view.phase === "over",
        active: view.phase === "running",
        ended: view.phase === "over",
        playerCount: view.players.length,
        botCount: view.players.filter((player) => player.bot).length,
        seated: game.match.humans.length > 0,
        mode: game.match.humans.length > 1 ? "local" : "solo",
      });
      const model = turnModel(game, view);
      game.sheet.main.dataset.phase = view.phase;
      setPhoneGamePlaying(document, view.phase === "running");
      game.sheet.main.dataset.week = String(view.week);
      game.sheet.main.dataset.part = view.part;
      game.sheet.main.dataset.current = view.current;
      game.controls.screen.render(model);
      game.receipts.reportLocal();
      syncPause(game, view, Boolean(model.hud));
    },
    localDeps,
  );
  return { runtime };
}
