import { type FuseLaneView } from "../game/index.js";
import { owesTour, tourSteps } from "./tour.js";
import type { LocalSession } from "./local-session.js";
import { store } from "./page-services.js";

export function createLocalTour(game: LocalSession) {
  // The first game on this device opens with the tour, once someone's week is on screen, with the clock stopped.
  let owed = owesTour(store);
  const showTour = (view: FuseLaneView, then: () => void) => {
    game.controls.screen.tour(tourSteps(view), then);
    showPaused();
  };
  const showPaused = () => {
    const touring = game.controls.screen.touring();
    game.sheet.paused.hidden =
      !game.clock.runtime.paused || touring || game.controls.matchMenuOpen;
    game.controls.screen.game.classList.toggle(
      "paused",
      game.clock.runtime.paused && !touring,
    );
  };
  return {
    showPaused,
    get owed() {
      return owed;
    },
    set owed(value: typeof owed) {
      owed = value;
    },
    showTour,
  };
}
