import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { type TourStep } from "./tour.js";
import type { TownScreen } from "./screen.js";
function tourKey(town: TownScreen, event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    town.tour.endTour();
  } else if (event.key === "ArrowRight" || event.key === "Enter")
    town.tour.stepTour(1);
  else if (event.key === "ArrowLeft") town.tour.stepTour(-1);
}
function closePanel(town: TownScreen, event: KeyboardEvent): void {
  // Escape with nothing here to close opens the menu (the shared top bar).
  if (town.profile.youOpen) {
    event.preventDefault();
    town.profile.youOpen = false;
    if (town.actions.model) town.render(town.actions.model);
  } else if (town.actions.model?.panel) {
    event.preventDefault();
    town.building.hidePanel();
  }
}
export function createScreenActions(town: TownScreen) {
  return {
    /** Everything the game adds to the page. */
    elements: [town.surface.game, town.round.results.element] as HTMLElement[],
    game: town.surface.game,
    /** The middle of the board, where cards open (the page's own cards, like PAUSED, go here too). */
    centre: town.building.centre,
    render: town.render,
    hidePanel: town.building.hidePanel,
    /** Shows the tour over the board; `done` runs once it is finished or skipped. */
    tour(steps: TourStep[], done: () => void) {
      if (steps.length === 0) return done();
      town.tour.tour = { steps, index: 0, done };
      town.building.hidePanel();
      town.profile.youOpen = false;
      if (town.actions.model) town.render(town.actions.model);
      town.tour.tourLayer.hidden = false;
      town.tour.underTour(true);
      town.tour.showTourStep();
    },
    /** Whether the tour is up: the page's own keys and cards stand aside. */
    touring: () => town.tour.tour !== undefined,
    destroy() {
      town.pointer.stopPlaytestInput();
      town.viewport.running = false;
    },
    keydown(event: KeyboardEvent) {
      if (playtestInputBlocked(town.surface.game.ownerDocument)) return;
      if (town.tour.tour) {
        tourKey(town, event);
        return;
      }
      if (event.key === "Escape") {
        closePanel(town, event);
      } else if (event.key === "Enter" && town.actions.model?.readyEntry)
        town.surface.play(town.actions.model.readyEntry);
    },
  };
}
