import type { Action } from "../engine/types.js";
import { DEFAULT_MAP } from "../online/maps.js";
import { isGuideSection } from "./guide.js";
import { TUTORIAL_STEPS } from "./tutorial.js";
import {
  isBuildKind,
  isResearchKind,
  constructionAvailability,
} from "../engine/catalog.js";
import { commandPageCount } from "./command-card.js";
import type { GameMode } from "./contracts.js";
import type { CraftApplication } from "./app.js";
import { actionCue } from "./action-cues.js";

export class UiActions {
  private readonly app: CraftApplication;
  private readonly slotAt;
  private readonly clickActions;
  constructor(app: CraftApplication) {
    this.app = app;
    const { state, dependencies } = app;

    this.slotAt = (target: Element): number =>
      Number(target.closest<HTMLElement>("[data-slot]")?.dataset.slot);

    this.clickActions = new Map<string, (target: Element) => void>([
      // Setup, tutorial, and navigation.
      [
        "guide",
        () => {
          state.screen = "guide";
          app.views.render();
        },
      ],
      [
        "guide-section",
        (target) => {
          const section =
            target.closest<HTMLElement>("[data-section]")?.dataset.section;
          if (isGuideSection(section)) state.guideSection = section;
          app.views.render();
        },
      ],
      ["help", app.views.openHelp],
      ["close-help", app.views.closeHelp],
      ["fullscreen", () => dependencies.fullscreen?.toggle()],
      ["tutorial", () => void app.matches.startTutorial()],
      [
        "tutorial-next",
        () => {
          if (!state.tutorial) return;
          state.tutorial = {
            step: Math.min(state.tutorial.step + 1, TUTORIAL_STEPS.length - 1),
          };
          app.hud.renderGame();
        },
      ],
      [
        "tutorial-close",
        () => {
          state.tutorial = null;
          app.hud.renderGame();
        },
      ],
      [
        "tutorial-play",
        () => {
          state.tutorial = null;
          app.matches.disposeSession();
          state.aiStrategy = "economy";
          this.setupFromMenu();
        },
      ],
      ["new-game", this.setupFromMenu],
      ["back-menu", app.matches.showMenu],
      ["retry-catalog", () => void app.setup.loadCatalog()],
      [
        "retry-map",
        () => {
          if (state.selectedId)
            void app.setup.loadSelectedMap(state.selectedId);
        },
      ],
      ["mode-sandbox", () => this.chooseMode("sandbox", "sandbox-12")],
      ["mode-combat-lab", () => this.chooseMode("combat-lab", "combat-lab-12")],
      ["mode-skirmish", () => this.chooseMode("skirmish", DEFAULT_MAP)],
      ["mode-watch", () => this.chooseMode("watch", DEFAULT_MAP)],
      ["start", app.matches.launch],

      // Room seats and lifecycle.
      [
        "multiplayer",
        () => {
          state.roomError = null;
          state.screen = "multiplayer";
          app.views.render();
        },
      ],
      ["create-room", () => void app.rooms.createRoom()],
      ["join-room", app.rooms.joinRoom],
      ["take-slot", this.takeSlot],
      ["move-slot", this.moveSlot],
      ["close-room-name", this.closeRoomName],
      ["join-seat", this.confirmSeat],
      ["add-bot", (target) => state.online?.addBot(this.slotAt(target))],
      [
        "remove-bot",
        (target) => {
          const id =
            target.closest<HTMLElement>("[data-bot-id]")?.dataset.botId;
          if (id) state.online?.removeBot(id);
        },
      ],
      ["start-room", () => state.online?.start()],
      ["rematch-room", () => state.online?.rematch()],
      ["lobby-room", () => state.online?.lobby()],
      ["leave-room", app.matches.showMenu],
      ["invite-friends", () => dependencies.friends?.open?.()],
      [
        "copy-room-link",
        () => {
          if (!state.online) return;
          const link = dependencies.online?.roomLink(state.online.code) ?? "";
          void navigator.clipboard?.writeText(link).catch(() => {});
        },
      ],

      // Board and match controls.
      ["close-panel", this.closePanel],
      [
        "next-command-page",
        () => {
          state.commandPage =
            (state.commandPage + 1) % commandPageCount(state.panel);
          app.hud.renderGame();
        },
      ],
      [
        "cancel-placement",
        () => {
          state.placement = null;
          state.placementCell = null;
          this.renderAndFocusBoard();
        },
      ],
      [
        "auto-expand",
        () => {
          const selected = this.selectedOwnStructure();
          if (selected?.structure.kind === "brain")
            this.dispatch({
              type: "setAutoExpand",
              enabled: !selected.owner.autoExpand,
            });
        },
      ],
      [
        "charge",
        () => {
          const selected = this.selectedOwnStructure();
          if (!selected) return;
          const cell = selected.structure.cell;
          this.dispatch({
            type: "setPriority",
            cell,
            weight: selected.owner.priorities[cell] === 3 ? 0 : 3,
          });
        },
      ],
      [
        "cancel-build",
        () => {
          if (state.selectedCell !== null)
            this.dispatch({
              type: "cancelConstruction",
              cell: state.selectedCell,
            });
        },
      ],
      ["cancel-research", () => this.dispatch({ type: "cancelResearch" })],
      ["reset", () => this.askToExit("reset")],
      ["leave", () => this.askToExit("leave")],
      [
        "cancel-confirm",
        () => {
          state.pending = null;
          app.views.render();
        },
      ],
      ["confirm-reset", app.matches.restart],
      ["confirm-leave", app.matches.showMenu],
      ["report-metric", this.changeReportMetric],
    ]);
  }

  dispatch(action: Action) {
    const app = this.app;
    const { state } = app;

    if (!state.session?.canControl) return;
    state.session?.dispatch(action);
    app.hud.renderGame();
  }

  readonly closePanel = () => {
    const app = this.app;
    const { state, root } = app;

    state.placement = null;
    state.placementCell = null;
    const previous = state.panel;
    state.panel = "inspect";
    state.commandPage = 0;
    app.hud.renderGame();
    root
      .querySelector<HTMLButtonElement>(`[data-action="panel-${previous}"]`)
      ?.focus?.();
  };

  private switchPanel(next: string) {
    const app = this.app;
    const { state, dependencies, root } = app;

    state.placement = null;
    state.placementCell = null;
    switch (next) {
      case "inspect":
      case "build":
      case "research":
      case "activity":
      case "particles":
        state.panel = state.panel === next ? "inspect" : next;
    }
    dependencies.audio?.play(state.panel === "inspect" ? "back" : "panel");
    state.commandPage = 0;
    app.hud.renderGame();
    if (state.panel !== "inspect")
      root
        .querySelector<HTMLButtonElement>(
          '.command-card [data-action="close-panel"]',
        )
        ?.focus?.();
  }

  private readonly setupFromMenu = () => {
    const app = this.app;
    const { state } = app;

    state.screen = "setup";
    state.mode = "skirmish";
    state.selectedId = DEFAULT_MAP;
    void app.setup.loadCatalog();
  };

  private chooseMode(next: GameMode, mapId: string) {
    const app = this.app;
    const { state } = app;

    state.mode = next;
    void app.setup.loadSelectedMap(mapId);
  }

  private readonly takeSlot = (target: Element) => {
    const { state, dependencies, root } = this.app;

    if (!state.online) return;
    state.playerName = dependencies.online?.savedName() || state.playerName;
    state.roomJoinSlot = this.slotAt(target);
    const name = state.playerName.trim();
    if (name) state.online.join(name, state.roomJoinSlot);
    else {
      root.querySelector<HTMLDialogElement>("[data-room-name]")?.showModal();
      root.querySelector<HTMLInputElement>("#player-name")?.focus();
    }
  };

  private readonly moveSlot = (target: Element) => {
    const { state } = this.app;

    if (!state.online) return;
    const room = state.online.room();
    const own = room.seats.find(
      (seat) => seat.id === room.self && !seat.watcher,
    );
    const slot = this.slotAt(target);
    if (own && Number.isInteger(slot)) state.online.join(own.name, slot);
  };

  private readonly closeRoomName = () => {
    const { root } = this.app;

    root.querySelector<HTMLDialogElement>("[data-room-name]")?.close();
  };

  private readonly confirmSeat = () => {
    const { state, dependencies } = this.app;

    if (!state.online) return;
    const name = state.playerName.trim();
    if (!name) return;
    dependencies.online?.saveName(name);
    state.online.join(name, state.roomJoinSlot);
    this.closeRoomName();
  };

  private readonly changeReportMetric = (target: Element) => {
    const app = this.app;

    app.shell.matchResults.selectMetric(
      target.closest<HTMLElement>("[data-metric]")?.dataset.metric,
    );
  };

  private renderAndFocusBoard() {
    const app = this.app;
    const { root } = app;

    app.hud.renderGame();
    root
      .querySelector<SVGSVGElement>("#nd-board")
      ?.focus?.({ preventScroll: true });
  }

  private beginPlacement(kind: string) {
    const { state, dependencies } = this.app;

    const owner = state.session
      ?.view()
      .players.find((p) => p.id === state.session?.localPlayerId);
    if (
      !isBuildKind(kind) ||
      !owner ||
      !constructionAvailability(owner, kind).allowed
    ) {
      dependencies.audio?.play("invalid");
      return;
    }
    dependencies.audio?.play("panel");
    state.placement = kind;
    state.placementCell = null;
    this.renderAndFocusBoard();
  }

  private selectedOwnStructure() {
    const { state } = this.app;

    if (!state.session || state.selectedCell === null) return;
    const world = state.session.view();
    const owner = world.players.find(
      (p) => p.id === state.session?.localPlayerId,
    );
    if (!owner) return;
    const structure = world.structures.find(
      (s) => s.cell === state.selectedCell && s.ownerId === owner.id,
    );
    if (structure) return { owner, structure };
  }

  private askToExit(next: "reset" | "leave") {
    const app = this.app;
    const { state } = app;

    if (state.session?.view().finished) {
      if (next === "reset") app.matches.restart();
      else app.matches.showMenu();
      return;
    }
    state.pending = next;
    app.views.render();
  }

  private roomSettings(open: boolean) {
    const settings = this.app.root.querySelector<HTMLDialogElement>(
      "[data-room-settings]",
    );
    if (open) settings?.showModal();
    else settings?.close();
  }

  onActionClick(button: HTMLElement, target: Element) {
    const { dependencies } = this.app;

    const action = button.dataset.action;
    if (action === "open-room-settings" || action === "close-room-settings") {
      this.roomSettings(action === "open-room-settings");
      return;
    }
    if (button.getAttribute("aria-disabled") === "true") {
      dependencies.audio?.play("invalid");
      button.focus?.();
      return;
    }
    if (action?.startsWith("panel-")) {
      this.switchPanel(action.slice(6));
      return;
    }
    this.issueAction(action, target);
  }

  private issueAction(action: string | undefined, target: Element) {
    const { dependencies } = this.app;
    const cue = actionCue(action);
    if (cue) dependencies.audio?.play(cue);
    if (action?.startsWith("build-")) this.beginPlacement(action.slice(6));
    else if (action?.startsWith("particle-")) {
      const kind = action.slice(9);
      if (kind === "pulse" || kind === "heavy" || kind === "swift")
        this.dispatch({ type: "setParticleKind", kind });
    } else if (action?.startsWith("research-")) {
      const research = action.slice(9);
      if (isResearchKind(research))
        this.dispatch({ type: "startResearch", research });
    } else if (action) this.clickActions.get(action)?.(target);
  }
}
