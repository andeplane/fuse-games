import { playtestInputBlocked } from "fuse-ui/playtest-input";
import type { Action, World, Player } from "../engine/types.js";
import { planNeuronPlacement } from "./neuron-placement.js";
import { minimapCell } from "../render/minimap.js";
import { battleFocusCell } from "../render/battle-focus.js";
import {
  constructionQueueAvailability,
  type BuildKind,
} from "../engine/catalog.js";
import type { CraftApplication } from "./app.js";
import { BOARD_ARROWS } from "./keyboard.js";

export class BoardInput {
  private readonly app: CraftApplication;

  constructor(app: CraftApplication) {
    this.app = app;
  }

  /** Points the camera at the minimap position under a pointer. */
  private minimapFocus(minimap: Element, x: number, y: number) {
    const app = this.app;

    const world = app.matches.gameWorld();
    const box = minimap.getBoundingClientRect();
    if (!world || !box.width || !box.height) return;
    app.shell.battlefield.camera?.focusCell(
      world.map.width,
      minimapCell(
        world,
        (x - box.left) / box.width,
        (y - box.top) / box.height,
      ),
    );
    app.shell.battlefield.updateMinimap();
  }

  readonly onPointerDown = (event: PointerEvent) => {
    const { root, state } = this.app;

    if (playtestInputBlocked(root.ownerDocument)) return;
    const minimap = (event.target as Element).closest?.("#nd-minimap");
    if (!minimap || state.pending || event.button !== 0) return;
    state.minimapDrag = event.pointerId;
    (
      minimap as Element & { setPointerCapture?(id: number): void }
    ).setPointerCapture?.(event.pointerId);
    this.minimapFocus(minimap, event.clientX, event.clientY);
  };

  readonly onPointerUp = (event: PointerEvent) => {
    const { state } = this.app;

    if (event.pointerId === state.minimapDrag) state.minimapDrag = null;
  };

  readonly onKeyUp = (event: KeyboardEvent) => {
    const app = this.app;

    const arrow = BOARD_ARROWS.get(event.key);
    if (arrow) app.shell.battlefield.camera?.hold(arrow.pan, false);
  };

  // Keys released while the window is in the background never arrive.
  readonly onFocusOut = (event: FocusEvent) => {
    if (event.relatedTarget) return;
    this.releaseCameraKeys();
  };

  releaseCameraKeys() {
    const app = this.app;

    for (const { pan } of BOARD_ARROWS.values())
      app.shell.battlefield.camera?.hold(pan, false);
  }

  private focusWatchedCell(
    world: Readonly<World>,
    cell: number | null | undefined,
  ) {
    const app = this.app;
    const { state } = app;

    if (cell === null || cell === undefined) return;
    state.selectedCell = cell;
    app.shell.battlefield.camera?.focusCell(world.map.width, cell);
    app.hud.renderGame();
  }

  private focusSpectatorTarget(target: Element): boolean {
    const { state } = this.app;

    const watchedId = target.closest<HTMLElement>("[data-watch-player]")
      ?.dataset.watchPlayer;
    if (
      target.closest('[data-action="find-battle"]') &&
      state.session &&
      !state.session.canControl &&
      !state.pending
    ) {
      const world = state.session.view();
      this.focusWatchedCell(world, battleFocusCell(world));
      return true;
    }
    if (
      watchedId &&
      state.session &&
      !state.session.canControl &&
      !state.pending
    ) {
      const world = state.session.view();
      const player = world.players.find((p) => p.id === watchedId);
      const cell =
        world.structures.find(
          (s) => s.ownerId === watchedId && s.kind === "brain",
        )?.cell ??
        world.map.spawns.find((s) => s.slot === player?.slot)?.cellIndex;
      this.focusWatchedCell(world, cell);
      return true;
    }

    return false;
  }

  readonly onClick = (event: MouseEvent) => {
    const app = this.app;
    const { root, dependencies, state } = app;

    if (playtestInputBlocked(root.ownerDocument)) return;
    dependencies.audio?.unlock();
    const target = event.target as Element;
    if (this.focusSpectatorTarget(target)) return;
    const tactical = target.closest<SVGSVGElement>("#nd-minimap");
    if (tactical && !state.pending) {
      this.minimapFocus(tactical, event.clientX, event.clientY);
      return;
    }
    const button = target.closest<HTMLElement>("[data-action]");
    if (button) return app.actions.onActionClick(button, target);
    this.selectTile(target, event.shiftKey);
  };

  private selectTile(target: Element, keepPlacing: boolean) {
    const { state, hud } = this.app;
    if (state.screen !== "game") return;
    const tile = target.closest<SVGElement>("[data-cell]");
    if (!tile) return;
    state.selectedCell = Number(tile.dataset.cell);
    if (state.placement) {
      this.placeAt(state.selectedCell, keepPlacing);
      return;
    }
    if (state.panel !== "build") state.panel = "inspect";
    hud.renderGame();
  }

  private ordersFor(
    world: Readonly<World>,
    owner: Player,
    cell: number,
    kind: BuildKind,
  ): Action[] {
    const plan =
      kind === "neuron" ? planNeuronPlacement(world, owner, cell) : null;
    return (plan?.cells ?? [cell]).map((next) => ({
      type: "queueConstruction",
      kind,
      cell: next,
    }));
  }

  placeAt(cell: number, keepPlacing = false) {
    const app = this.app;
    const { state, dependencies } = app;

    if (!state.session?.canControl) return;
    const world = state.session?.view();
    const owner = world?.players.find(
      (p) => p.id === state.session?.localPlayerId,
    );
    state.placementCell = cell;
    state.placementMessage = "";
    if (
      state.placement &&
      world &&
      owner &&
      constructionQueueAvailability(world, owner, state.placement, cell).allowed
    ) {
      const orders = this.ordersFor(world, owner, cell, state.placement);
      if (!orders.length) {
        app.hud.renderGame();
        return;
      }
      if (!state.session.dispatchBatch(orders)) {
        state.placementMessage = "Build orders are busy. Try again.";
        app.hud.renderGame();
        return;
      }
      if (!keepPlacing) {
        state.placement = null;
        state.placementCell = null;
      }
      app.hud.renderGame();
    } else {
      if (state.placement && world && owner)
        dependencies.audio?.play("invalid");
      app.hud.renderGame();
    }
  }

  readonly onPointerMove = (event: PointerEvent) => {
    const app = this.app;
    const { root, state } = app;

    if (playtestInputBlocked(root.ownerDocument)) return;
    if (event.pointerId === state.minimapDrag) {
      const minimap = root.querySelector("#nd-minimap");
      if (minimap && event.buttons)
        this.minimapFocus(minimap, event.clientX, event.clientY);
      else state.minimapDrag = null;
      return;
    }
    if (
      !state.placement ||
      state.pending ||
      event.pointerType === "touch" ||
      event.buttons
    )
      return;
    const tile = (event.target as Element).closest<SVGElement>(
      "#nd-board [data-cell]",
    );
    const cell = tile ? Number(tile.dataset.cell) : null;
    if (cell !== state.placementCell) {
      state.placementCell = cell;
      state.placementMessage = "";
      app.hud.renderGame();
    }
  };
}
