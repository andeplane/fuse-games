import { setPhoneGamePlaying } from "fuse-ui/embedded";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import type { LocalSession } from "./local-session.js";

import { localDeps, reports } from "./page-services.js";

function inputOwnsKey(event: KeyboardEvent): boolean {
  return (
    event.target instanceof HTMLInputElement ||
    (event.target instanceof HTMLButtonElement &&
      (event.key === "Enter" || event.key === " "))
  );
}
function handleKey(game: LocalSession, event: KeyboardEvent): void {
  if (event.repeat || playtestInputBlocked(document)) return;
  if (game.controls.gameMenu.isOpen()) return;
  if (game.controls.screen.touring()) {
    // The tour's own keys (arrows, Escape); Enter on its focused button already presses it.
    if (!(event.key === "Enter" && event.target instanceof HTMLButtonElement))
      game.controls.screen.keydown(event);
    return;
  }
  // Typing in a field, or Enter/Space pressing a focused button, is not a game key.
  if (inputOwnsKey(event)) return;
  if (event.key === "p") {
    if (game.match.room.stage === "running")
      game.clock.runtime.setPaused(!game.clock.runtime.paused);
  }
  // The clock is stopped: no key plays (or skips a handoff) until RESUME.
  else if (!game.clock.runtime.paused) game.controls.screen.keydown(event);
}
export function createLocalLifetime(game: LocalSession) {
  const setPaused = (on: boolean) => game.clock.runtime.setPaused(on);
  game.controls.pause.onclick = () => setPaused(!game.clock.runtime.paused);
  game.sheet.resume.onclick = () => setPaused(false);
  game.sheet.howTo.onclick = () =>
    game.tour.showTour(game.match.view(), game.tour.showPaused);
  const toMenu = () => {
    game.clock.runtime.stop();
    game.forget();
    cleanup();
    game.navigation.menu();
  };
  game.sheet.saveQuit.onclick = toMenu;
  // A phone that locks or switches app pauses the clock rather than burning a turn.
  const onVisibility = () => {
    if (document.hidden && game.match.room.stage === "running") setPaused(true);
  };
  const onKey = (event: KeyboardEvent) => handleKey(game, event);
  const onHide = () => game.clock.runtime.save();
  // The finished local clock no longer emits frames; signing in on the result can still save its history.
  const stopReports = localDeps.every(game.receipts.reportLocal, 1000);
  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("keydown", onKey);
  window.addEventListener("pagehide", onHide);
  const cleanup = () => {
    setPhoneGamePlaying(document, false);
    reports.snapshot = undefined;
    stopReports();
    game.controls.gameMenu.dispose();
    game.controls.screen.destroy();
    document.removeEventListener("visibilitychange", onVisibility);
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("pagehide", onHide);
  };
  const leave = () => {
    game.clock.runtime.stop();
    cleanup();
  };
  return { toMenu, leave };
}
