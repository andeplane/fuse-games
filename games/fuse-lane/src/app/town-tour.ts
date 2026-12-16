import { button, el } from "fuse-ui";
import { type MapPoint } from "../game/index.js";
import { toScreen, type Rect } from "./layout.js";
import { tourArea, tourFocus, type TourHud, type TourStep } from "./tour.js";
import type { TownScreen } from "./screen.js";
import { text } from "./screen-text.js";
function spotlight(
  town: TownScreen,
  step: TourStep,
  {
    box,
    area,
    targets,
  }: {
    box: DOMRect;
    area: ReturnType<typeof tourArea>;
    targets: Record<TourHud, HTMLElement>;
  },
): Rect | undefined {
  let spot: Rect | undefined;
  if (step.hud) {
    const rect = targets[step.hud].getBoundingClientRect();
    if (rect.width > 0)
      spot = {
        x: rect.left - box.left - 6,
        y: rect.top - box.top - 6,
        w: rect.width + 12,
        h: rect.height + 12,
      };
  } else if (area && town.viewport.view && town.viewport.camera) {
    const from = toScreen(town.viewport.view, town.viewport.camera, [
        area.x,
        area.y,
      ]),
      to = toScreen(town.viewport.view, town.viewport.camera, [
        area.x + area.w,
        area.y + area.h,
      ]);
    spot = {
      x: from.x - 8,
      y: from.y - 8,
      w: to.x - from.x + 16,
      h: to.y - from.y + 16,
    };
  }
  return spot;
}
function placeCard(
  spot: Rect,
  box: DOMRect,
  {
    edge,
    tourSpot,
    tourCard,
  }: { edge: Rect; tourSpot: HTMLElement; tourCard: HTMLElement },
): void {
  // Kept on screen: two places far apart, or one by the edge the camera cannot pass, are framed up to the edge of
  // the board the HUD leaves free.

  const left = Math.max(edge.x + 4, spot.x),
    top = Math.max(edge.y + 4, spot.y),
    right = Math.min(edge.x + edge.w - 4, spot.x + spot.w),
    bottom = Math.min(edge.y + edge.h - 4, spot.y + spot.h);
  tourSpot.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  tourSpot.style.width = `${Math.round(Math.max(0, right - left))}px`;
  tourSpot.style.height = `${Math.round(Math.max(0, bottom - top))}px`;
  // The card sits just below or above the spotlight when it fits there, else along the far edge of the screen.
  const width = tourCard.offsetWidth,
    height = tourCard.offsetHeight,
    gap = 12;
  let at = bottom + gap + height <= box.height - gap ? bottom + gap : -1;
  if (at < 0 && top - gap - height >= gap) at = top - gap - height;
  tourCard.dataset.at =
    at >= 0 ? "near" : (top + bottom) / 2 < box.height / 2 ? "bottom" : "top";
  tourCard.style.top = at >= 0 ? `${Math.round(at)}px` : "";
  const middle = Math.min(
    Math.max((left + right) / 2, width / 2 + gap),
    box.width - width / 2 - gap,
  );
  tourCard.style.left = `${Math.round(middle)}px`;
}
export function createTownTour(town: TownScreen) {
  // ---- the tour: a card that points at a HUD piece or frames places on the map, over everything else ----
  const tourLayer = el("div", "", "fl-tour"),
    tourSpot = el("div", "", "fl-tour-spot"),
    tourCard = el("section", "", "fl-sheet fl-tour-card"),
    tourCount = el("small", "", "fl-tour-count"),
    tourTitle = el("h2", "", "fl-tour-title"),
    tourBody = el("p", "", "fl-tour-body"),
    tourSkip = button("SKIP", "fl-tour-skip"),
    tourBack = button("BACK", "fl-tour-back"),
    tourNext = button("NEXT", "fl-primary fl-tour-next"),
    tourActions = el("div", "", "fl-tour-actions");
  tourCard.setAttribute("role", "dialog");
  tourCard.setAttribute("aria-live", "polite");
  tourActions.append(tourSkip, tourBack, tourNext);
  tourCard.append(tourCount, tourTitle, tourBody, tourActions);
  tourLayer.append(tourSpot, tourCard);
  tourLayer.hidden = true;
  const tourTargets: Record<TourHud, HTMLElement> = {
    clock: town.status.youButton,
    goals: town.status.hudGoals.element,
    tip: town.checklist.tip,
    list: town.checklist.checklist,
  };
  let tour: { steps: TourStep[]; index: number; done: () => void } | undefined;
  /** Where the camera heads while a tour card frames places, in map px. */
  let tourAt: MapPoint | undefined;
  function showTourStep(): void {
    if (!tour) return;
    const step = tour.steps[tour.index]!,
      last = tour.index === tour.steps.length - 1;
    text(tourCount, `${tour.index + 1} of ${tour.steps.length}`);
    text(tourTitle, step.title);
    text(tourBody, step.body);
    text(tourNext, last ? "LET'S GO" : "NEXT");
    tourBack.hidden = tour.index === 0;
    tourSkip.hidden = last;
    tourAt = tourFocus(step.places ?? []);
    tourLayer.classList.toggle("plain", !step.hud && !step.places?.length);
    placeTourSpot();
    tourNext.focus({ preventScroll: true });
  }
  /** While the tour is up, nothing under it takes a tap, a click or the keyboard's focus. */
  function underTour(inert: boolean): void {
    for (const part of town.surface.game.children)
      if (part !== tourLayer) part.toggleAttribute("inert", inert);
  }
  function endTour(): void {
    const finished = tour;
    tour = undefined;
    tourAt = undefined;
    tourLayer.hidden = true;
    underTour(false);
    town.viewport.follow = true;
    finished?.done();
  }
  function stepTour(by: number): void {
    if (!tour) return;
    const next = tour.index + by;
    if (next >= tour.steps.length) return endTour();
    tour.index = Math.max(0, next);
    showTourStep();
  }
  tourNext.onclick = () => stepTour(1);
  tourBack.onclick = () => stepTour(-1);
  tourSkip.onclick = () => endTour();
  /** Moves the spotlight onto this card's target (each frame, as the camera glides) and puts the card out of its way. */
  function placeTourSpot(): void {
    if (!tour) return;
    const step = tour.steps[tour.index]!;
    const box = town.surface.game.getBoundingClientRect(),
      area = tourArea(step.places ?? []);
    const spot = spotlight(town, step, { box, area, targets: tourTargets });
    tourSpot.hidden = !spot;
    tourLayer.classList.toggle("plain", !spot);
    if (!spot) {
      tourCard.dataset.at = "middle";
      tourCard.style.left = tourCard.style.top = "";
      return;
    }
    const edge =
      area && town.viewport.view
        ? town.viewport.view.free
        : { x: 0, y: 0, w: box.width, h: box.height };
    placeCard(spot, box, { edge, tourSpot, tourCard });
  }
  return {
    tourLayer,
    get tourAt() {
      return tourAt;
    },
    get tour() {
      return tour;
    },
    set tour(value: typeof tour) {
      tour = value;
    },
    placeTourSpot,
    underTour,
    showTourStep,
    endTour,
    stepTour,
  };
}
