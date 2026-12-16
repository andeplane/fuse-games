import { type ScreenModel } from "./presenter.js";
import { button, createRoundControls, el } from "fuse-ui";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { TOWN_CONTROLS, TOWN_GOAL } from "./control-guide.js";
import { PLACES } from "../game/index.js";
import type { TownScreen } from "./screen.js";
export function createGameSurface(town: TownScreen) {
  const play = (body: readonly unknown[] | undefined) => {
    if (body && !playtestInputBlocked(game.ownerDocument))
      town.driver().play(body);
  };
  const game = el("section", "", "fl-game");
  const startupControls = createRoundControls({
    controls: TOWN_CONTROLS,
    touchControls: TOWN_CONTROLS,
    goal: TOWN_GOAL,
  });
  startupControls.element.classList.add("fl-startup-controls");
  game.append(startupControls.element);

  // ---- the board ----
  const stage = el("div", "", "fl-stage"),
    canvas = el("canvas"),
    context = canvas.getContext("2d")!;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "The city: tap a building to walk there");
  stage.append(canvas);
  // For keyboards and screen readers (the board is a picture): one button per place, out of sight.
  const strip = el("nav", "", "fl-strip");
  strip.setAttribute("aria-label", "Places");
  const stripButtons = PLACES.map((place, index) => {
    const go = button(place.name, "fl-place");
    go.onclick = () => town.actions.walk(index);
    strip.append(go);
    return go;
  });
  return {
    play,
    game,
    stage,
    strip,
    startupControls,
    stripButtons,
    context,
    canvas,
  };
}

export function createTownActions(town: TownScreen) {
  town.surface.game.append(
    town.surface.stage,
    town.surface.strip,
    town.status.rivals.element,
    town.building.centre,
    town.status.hud,
    town.checklist.checklist,
    town.checklist.tip,
    town.checklist.waiting,
    town.checklist.tvBar,
    town.round.toast,
    town.tour.tourLayer,
  );

  let model: ScreenModel | undefined;
  function walk(place: number): void {
    if (!model?.walk) return;
    town.profile.youOpen = false;
    town.building.hiddenPanel = "";
    if (model.panel?.place === place) {
      town.render(model);
      return;
    }
    town.surface.play(model.walk(place));
  }
  return {
    walk,
    get model() {
      return model;
    },
    set model(value: typeof model) {
      model = value;
    },
  };
}
