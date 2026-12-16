import { playtestInputBlocked } from "fuse-ui/playtest-input";
import type { MapDefinition } from "../engine/types.js";
import { escapeIsTaken } from "fuse-ui";
import type { PanDirection } from "../render/camera.js";
import type { CraftApplication } from "./app.js";

interface BoardArrow {
  pan: PanDirection;
  column: number;
  row: number;
}

export const BOARD_ARROWS = new Map<string, BoardArrow>([
  ["ArrowLeft", { pan: "left", column: -1, row: 0 }],
  ["ArrowRight", { pan: "right", column: 1, row: 0 }],
  ["ArrowUp", { pan: "up", column: 0, row: -1 }],
  ["ArrowDown", { pan: "down", column: 0, row: 1 }],
]);

export class Keyboard {
  private readonly app: CraftApplication;

  constructor(app: CraftApplication) {
    this.app = app;
  }

  /**
   * Escape closes How to play wherever focus is, even when it fell to the
   * page body, so it listens on the document rather than the app root. On a page with a head of its own it is
   * Back, as in every menu: not while a dialog, the game menu or the app portal is open (Escape is theirs), and
   * not from a field being typed in or a list being picked from. The room is left by its Back alone, as in
   * every game: Escape there does nothing.
   */
  readonly onDocumentKeyDown = (event: KeyboardEvent) => {
    const app = this.app;
    const { root, state } = app;

    if (playtestInputBlocked(root.ownerDocument)) return;
    if (event.key !== "Escape") return;
    if (state.helpOpen && state.screen === "game") {
      event.preventDefault();
      app.views.closeHelp();
      return;
    }
    if (state.pending || escapeIsTaken(event, root.ownerDocument)) return;
    if ((event.target as Element | null)?.closest?.("input, select, textarea"))
      return;
    const back = root.querySelector<HTMLElement>(".screen-heading .fui-back");
    if (!back) return;
    event.preventDefault();
    back.click();
  };

  private confirmationKey(event: KeyboardEvent) {
    const app = this.app;
    const { state, root } = app;

    if (event.key === "Escape") {
      event.preventDefault();
      state.pending = null;
      app.views.render();
      return;
    }
    if (event.key !== "Tab") return;
    const controls = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button'),
    );
    const current = controls.findIndex(
      (control) => control === root.ownerDocument.activeElement,
    );
    const next = current + (event.shiftKey ? -1 : 1);
    event.preventDefault();
    controls[(next + controls.length) % controls.length]?.focus();
  }

  private cancelBoardMode(event: KeyboardEvent): boolean {
    const app = this.app;
    const { state } = app;

    if (event.key !== "Escape") return false;
    if (state.placement) {
      event.preventDefault();
      state.placement = null;
      state.placementCell = null;
      app.hud.renderGame();
      return true;
    }
    if (state.panel === "inspect") return false;
    event.preventDefault();
    app.actions.closePanel();
    return true;
  }

  private activateShortcut(event: KeyboardEvent): boolean {
    const app = this.app;
    const { dependencies, root } = app;

    if (event.repeat) return false;
    const key = event.key.toLowerCase();
    if (key === "f" && dependencies.fullscreen) {
      event.preventDefault();
      dependencies.fullscreen.toggle();
      return true;
    }
    if (key === "m" && dependencies.audio && !dependencies.forcedMute) {
      event.preventDefault();
      app.shell.toggleMute();
      return true;
    }
    if (key.length !== 1 || !"qweasd".includes(key)) return false;
    const command = root.querySelector<HTMLButtonElement>(
      `.command-card [aria-keyshortcuts="${key.toUpperCase()}"]`,
    );
    if (command) {
      event.preventDefault();
      command.click();
    }
    return true;
  }

  private moveSelection(
    map: MapDefinition,
    current: number,
    arrow: BoardArrow,
  ) {
    const app = this.app;
    const { state } = app;

    const { width, height } = map;
    const column = Math.max(
      0,
      Math.min(width - 1, (current % width) + arrow.column),
    );
    const row = Math.max(
      0,
      Math.min(height - 1, Math.floor(current / width) + arrow.row),
    );
    state.selectedCell = row * width + column;
    if (state.placement) state.placementCell = state.selectedCell;
    app.hud.renderGame();
    app.shell.battlefield.camera?.ensureCellVisible(width, state.selectedCell);
  }

  private moveOrPlace(event: KeyboardEvent, arrow: BoardArrow | undefined) {
    const app = this.app;
    const { root, state } = app;

    const onMinimap = event.target === root.querySelector("#nd-minimap");
    if (!onMinimap && event.target !== root.querySelector("#nd-board")) return;
    const world = app.matches.gameWorld();
    if (!world) return;
    const current = state.selectedCell ?? 0;
    if (onMinimap && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      app.shell.battlefield.camera?.focusCell(world.map.width, current);
      app.shell.battlefield.updateMinimap();
      return;
    }
    if (arrow) {
      event.preventDefault();
      this.moveSelection(world.map, current, arrow);
      return;
    }
    if (event.key !== "Enter" || state.selectedCell === null) return;
    if (world.map.cells[state.selectedCell]?.terrain !== "open") return;
    event.preventDefault();
    if (state.placement)
      app.pointer.placeAt(state.selectedCell, event.shiftKey);
  }

  private acceptsShortcut(event: KeyboardEvent): boolean {
    const target = event.target as Element | null;
    return (
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !target?.closest?.('input, select, textarea, [contenteditable="true"]')
    );
  }

  readonly onKeyDown = (event: KeyboardEvent) => {
    const app = this.app;
    const { root, state } = app;

    if (playtestInputBlocked(root.ownerDocument)) return;
    if (
      app.shell.gameMenu.isOpen() ||
      root.querySelector(".fui-top-bar-menu[open]")
    )
      return;
    if (app.shell.results.open || (state.helpOpen && state.screen === "game"))
      return;
    if (state.pending) {
      this.confirmationKey(event);
      return;
    }
    if (state.screen !== "game" || this.cancelBoardMode(event)) return;

    const arrow = BOARD_ARROWS.get(event.key);
    if (this.acceptsShortcut(event)) {
      // Bare arrows pan while held; Shift+arrows and placement move the cursor.
      if (arrow && !state.placement && !event.shiftKey) {
        event.preventDefault();
        app.shell.battlefield.camera?.hold(arrow.pan, true);
        return;
      }
      if (this.activateShortcut(event)) return;
    }
    this.moveOrPlace(event, arrow);
  };
}
