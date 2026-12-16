import { type FuseLaneView } from "../game/index.js";
import type { Art } from "./art.js";
import { type Viewer } from "./presenter.js";
import { createGameSurface, createTownActions } from "./game-surface.js";
import { createCashClock } from "./cash-clock.js";
import { createBuildingPanel } from "./building-panel.js";
import { createPlayerSheet, createPlayerDetails } from "./player-sheet.js";
import { createTurnEnd, createWeeklyBriefing } from "./turn-end.js";
import { createChecklistPanel } from "./checklist-panel.js";
import { createTownTour } from "./town-tour.js";
import { createOfferCards } from "./offer-cards.js";
import { createTownRenderer } from "./render-town.js";
import { createBoardViewport, attachBoard } from "./board-viewport.js";
import { createScreenActions } from "./screen-actions.js";
export { money, pop, text } from "./screen-text.js";

/**
 * The game screen, shared by a match on this device and an online room. The city's map fills the screen; a slim HUD
 * floats over its edges (hours, money, goals, CALL IT A WEEK, pause and menu); everything else opens in the middle
 * of the board: the place panels, the "you" panel, the Monday briefing, the hot-seat handoff and the result. On a
 * wide screen the rivals sit in the corners; on a phone they show at the top of every place panel. The camera follows
 * this device's player and can be dragged (on a phone held upright the map is as tall as the screen and pans
 * sideways); a tap on a building walks there. It renders a `ScreenModel` and hands every tap back as a play entry
 * body; the board is drawn each animation frame from the driver's two newest frames.
 */
export interface Driver {
  play(body: readonly unknown[]): boolean;
  frameTiming():
    { older?: FuseLaneView; newer: FuseLaneView; tick: number } | undefined;
}

export interface ScreenHooks {
  /** The result's bar: REMATCH and Back to lobby online, PLAY AGAIN and MENU on this device. */
  again(): void;
  back(): void;
  /** Leave on an online room's result, which covers the page's own LEAVE. */
  leave?(): void;
  /** The room's friends, for a friend button beside another player's name. */
  friends?: {
    publicIdOfMember(id: string): string | undefined;
    friendButton(publicId: string): HTMLElement;
  };
  /** Small buttons for the HUD's corner (pause, menu, leave). */
  controls?: HTMLElement[];
  /** The shared screen's line under its clock, e.g. how to join. */
  tvNote?: string;
  /** The "Getting started" checklist was folded or unfolded, or hidden or brought back. */
  checklist?: {
    fold(open: boolean): void;
    hide(owner: string, hidden: boolean): void;
  };
}

export interface ScreenOptions {
  /** Draw the street graph and the tap outlines over the map (`?debug-roads`). */
  debugRoads?: boolean;
}

/** A match owns its screens, subscriptions and input state for the lifetime of the driver. */
class TownScreen {
  readonly surface;
  readonly status;
  readonly building;
  readonly profile;
  readonly briefing;
  readonly round;
  readonly checklist;
  readonly tour;
  readonly actions;
  readonly cards;
  readonly details;
  readonly render;
  readonly viewport;
  readonly pointer;

  readonly api;
  readonly driver: () => Driver;
  constructor(
    readonly art: Art,
    readonly viewer: Viewer,
    driver: () => Driver,
    readonly hooks: ScreenHooks,
    readonly options: ScreenOptions,
  ) {
    this.driver = () => driver();
    this.surface = createGameSurface(this);
    this.status = createCashClock(this);
    this.building = createBuildingPanel(this);
    this.profile = createPlayerSheet(this);
    this.briefing = createWeeklyBriefing(this);
    this.round = createTurnEnd(this);
    this.checklist = createChecklistPanel(this);
    this.tour = createTownTour(this);
    this.actions = createTownActions(this);
    this.cards = createOfferCards(this);
    this.details = createPlayerDetails(this);
    this.render = createTownRenderer(this);
    // Registration can immediately cancel input if a playtest report already owns focus.
    this.viewport = createBoardViewport(this);
    this.pointer = attachBoard(this);
    this.api = createScreenActions(this);
  }
}
export type { TownScreen };
export function createGameScreen(
  art: Art,
  viewer: Viewer,
  driver: () => Driver,
  hooks: ScreenHooks,
  options: ScreenOptions = {},
) {
  return new TownScreen(art, viewer, driver, hooks, options).api;
}
