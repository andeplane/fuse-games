import { button, el } from "fuse-ui";
import { playtestState } from "./playtest-state.js";
import type { LocalSession } from "./local-session.js";
import { app, reports } from "./page-services.js";

export function createPauseSheet(game: LocalSession) {
  const paused = el("section", "", "fl-sheet fl-paused"),
    resume = button("RESUME", "fl-primary"),
    howTo = button("HOW TO PLAY"),
    saveQuit = button("SAVE AND QUIT");
  paused.append(
    el("h2", "PAUSED", "fl-banner"),
    el(
      "p",
      "The clock is stopped. Your game is saved on this device.",
      "fl-hint",
    ),
    resume,
    howTo,
    saveQuit,
  );
  paused.hidden = true;
  game.controls.screen.centre.append(paused);
  const main = el("main", "", "fl-room fl-playing");
  main.append(...game.controls.screen.elements);
  // The clock is stopped: a tap on the map, a place, a place's card or CALL IT A WEEK would do nothing, so it points
  // at RESUME instead of being swallowed. The pause and menu buttons, the you panel, closing a panel, the checklist
  // and the tip still work.
  main.addEventListener(
    "click",
    (event) => {
      if (
        !game.clock.runtime.paused ||
        game.controls.screen.touring() ||
        paused.hidden
      )
        return;
      const target = event.target as Element | null;
      if (
        !target?.closest?.(
          ".fl-stage, .fl-strip, .fl-end-week, .fl-panel:not(.fl-you) .fl-card",
        )
      )
        return;
      event.stopPropagation();
      event.preventDefault();
      paused.classList.remove("nudge");
      void paused.offsetWidth; // restart the animation
      paused.classList.add("nudge");
      resume.focus();
    },
    true,
  );
  app.replaceChildren(main);
  reports.snapshot = () =>
    playtestState(
      game.match.room,
      game.match.room.order[game.match.room.turn] ?? "p1",
    );
  window.scrollTo(0, 0);
  return { paused, main, resume, howTo, saveQuit };
}
