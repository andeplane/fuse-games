import { bundledMap } from "../online/maps.js";
import { isOpeningChoice } from "./contracts.js";
import type { CraftApplication } from "./app.js";

type FormField = HTMLInputElement | HTMLSelectElement;
export class FormActions {
  private readonly app: CraftApplication;
  private readonly fieldChanges;
  constructor(app: CraftApplication) {
    this.app = app;
    const { state } = app;

    // A handler returning false lets the same element fall through to preferences.
    // Matched room fields consume the change while online, even if their value is invalid.
    this.fieldChanges = new Map<string, (target: FormField) => false | void>([
      [
        "room-map",
        (target) => {
          if (!state.online) return false;
          if (bundledMap(target.value))
            state.online.configure({ mapId: target.value });
        },
      ],
      [
        "room-strategy",
        (target) => {
          if (!state.online) return false;
          if (isOpeningChoice(target.value))
            state.online.configure({ aiStrategy: target.value });
        },
      ],
      [
        "room-powerups",
        (target) => {
          if (!state.online) return false;
          state.online.configure({
            powerups: (target as HTMLInputElement).checked,
          });
        },
      ],
      [
        "powerups",
        (target) => {
          state.powerups = (target as HTMLInputElement).checked;
        },
      ],
      ["map", (target) => void app.setup.loadSelectedMap(target.value)],
      [
        "first-strategy",
        (target) => {
          if (!isOpeningChoice(target.value)) return false;
          state.firstAiStrategy = target.value;
        },
      ],
      [
        "strategy",
        (target) => {
          if (!isOpeningChoice(target.value)) return false;
          state.aiStrategy = target.value;
        },
      ],
      [
        "spawn",
        (target) => {
          state.selectedSlot = Number(target.value);
          app.views.render();
        },
      ],
      [
        "priority",
        (target) => {
          if (state.selectedCell === null) return false;
          app.actions.dispatch({
            type: "setPriority",
            cell: state.selectedCell,
            weight: Number(target.value),
          });
          // A queued or rejected command can leave the authoritative priority unchanged.
          target.value = target.getAttribute("value") ?? "0";
        },
      ],
    ]);
  }

  /** Text fields retain their drafts before a commit, including across renders. */
  private updateTextField(target: FormField): boolean {
    const { state } = this.app;

    switch (target.dataset.field) {
      case "room-code":
        state.roomCode = target.value;
        return true;
      case "player-name":
        state.playerName = target.value;
        return true;
      default:
        return false;
    }
  }

  readonly onInput = (event: Event) => {
    this.updateTextField(event.target as FormField);
  };

  private changePreference(setting: string, target: FormField) {
    const app = this.app;
    const { state, root, dependencies } = app;

    if (setting === "volume") {
      state.preferences = {
        ...state.preferences,
        volume: Number(target.value),
      };
    } else if (setting === "reducedMotion" || setting === "edgeScroll") {
      state.preferences = {
        ...state.preferences,
        [setting]: (target as HTMLInputElement).checked,
      };
    }
    if (setting === "edgeScroll")
      app.shell.battlefield.camera?.setEdgeScroll(
        !root.querySelector(".fui-top-bar-menu[open]") &&
          state.preferences.edgeScroll,
      );
    dependencies.preferences.write(state.preferences);
    dependencies.audio?.configure(state.preferences);
    dependencies.audio?.unlock();
    if (state.screen === "game") app.hud.renderGame();
  }

  readonly onChange = (event: Event) => {
    const { dependencies, state } = this.app;

    const target = event.target as FormField;
    const { debug, field, setting } = target.dataset;
    if (debug && dependencies.debug) {
      if (debug === "construction")
        state.instantConstruction = (target as HTMLInputElement).checked;
      if (debug === "research")
        state.instantResearch = (target as HTMLInputElement).checked;
      return;
    }
    if (this.updateTextField(target)) return;
    const change = field ? this.fieldChanges.get(field) : undefined;
    if (change && change(target) !== false) return;
    if (setting) this.changePreference(setting, target);
  };
}
