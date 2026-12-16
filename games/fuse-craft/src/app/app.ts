import { createGameControls } from "./game-controls.js";
import { MatchSession } from "./match-session.js";
import { MapSelection } from "./map-selection.js";
import { ScreenMarkup } from "./screen-markup.js";
import { CommandDock } from "./command-dock.js";
import { GameHud } from "./game-hud.js";
import { RoomSession } from "./room-session.js";
import { ScreenLifecycle } from "./screen-lifecycle.js";
import { UiActions } from "./ui-actions.js";
import { BoardInput } from "./board-input.js";
import { FormActions } from "./form-actions.js";
import { Keyboard } from "./keyboard.js";
import { createAppListeners } from "./app-listeners.js";
import { CraftState, type AppDependencies } from "./craft-state.js";
export type { AppDependencies } from "./craft-state.js";
export { actionCue } from "./action-cues.js";

/** One set of collaborating controllers per mounted root. Only the listener owner starts or stops the app. */
class CraftApplication {
  readonly state: CraftState;
  readonly shell;
  readonly matches;
  readonly setup;
  readonly pages;
  readonly sidebar;
  readonly hud;
  readonly rooms;
  readonly views;
  readonly actions;
  readonly pointer;
  readonly forms;
  readonly keys;
  readonly root: HTMLElement;
  readonly dependencies: AppDependencies;
  constructor(root: HTMLElement, dependencies: AppDependencies) {
    this.root = root;
    this.dependencies = dependencies;
    this.state = new CraftState(dependencies);
    this.shell = createGameControls(this);
    this.matches = new MatchSession(this);
    this.setup = new MapSelection(this);
    this.pages = new ScreenMarkup(this);
    this.sidebar = new CommandDock(this);
    this.hud = new GameHud(this);
    this.rooms = new RoomSession(this);
    this.views = new ScreenLifecycle(this);
    this.actions = new UiActions(this);
    this.pointer = new BoardInput(this);
    this.forms = new FormActions(this);
    this.keys = new Keyboard(this);
  }
}
export function mountFuseCraft(
  root: HTMLElement,
  dependencies: AppDependencies,
): { dispose(): void } {
  return createAppListeners(new CraftApplication(root, dependencies));
}

export type { CraftApplication };
