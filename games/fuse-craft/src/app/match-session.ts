import type { World } from "../engine/types.js";
import { AI_STRATEGIES, type AiStrategy } from "../engine/types.js";
import { randomOpening } from "../engine/ai.js";
import { TUTORIAL_MAP } from "./tutorial.js";
import type { OpeningChoice } from "./contracts.js";
import type { CraftApplication } from "./app.js";

export class MatchSession {
  private readonly app: CraftApplication;

  constructor(app: CraftApplication) {
    this.app = app;
  }

  readonly restart = () => {
    const app = this.app;
    const { state } = app;

    if (state.online) {
      state.pending = null;
      state.online.lobby();
      return;
    }
    // A random opening is drawn again for every new match.
    if (
      (state.mode === "skirmish" || state.mode === "watch") &&
      (state.aiStrategy === "random" ||
        (state.mode === "watch" && state.firstAiStrategy === "random"))
    ) {
      state.pending = null;
      this.launch();
      return;
    }
    app.shell.battlefield.resetCamera();
    state.placement = null;
    state.placementCell = null;
    state.panel = "inspect";
    state.commandPage = 0;
    state.pending = null;
    state.session?.reset();
    // A restarted tutorial starts its coaching over, brain unselected.
    if (state.tutorial) state.tutorial = { step: 0 };
    state.selectedCell = state.tutorial
      ? null
      : (state.session
          ?.view()
          .structures.find(
            (s) =>
              s.ownerId === state.session?.localPlayerId && s.kind === "brain",
          )?.cell ?? null);
    app.views.render();
  };

  cancelLoads() {
    const { state } = this.app;

    state.generation++;
    state.aborter?.abort();
    state.aborter = null;
  }

  disposeSession() {
    const app = this.app;
    const { state } = app;

    app.shell.battlefield.stopSession();
    state.unsubscribe?.();
    state.unsubscribe = null;
    state.session?.dispose();
    state.session = null;
    state.online = null;
  }

  readonly showMenu = () => {
    const app = this.app;
    const { state, dependencies } = app;

    app.shell.gameMenu.close();
    this.cancelLoads();
    if (state.online) dependencies.online?.leaveRoom();
    this.disposeSession();
    state.pending = null;
    state.helpOpen = false;
    state.tutorial = null;
    state.tutorialError = null;
    state.launchError = null;
    state.screen = "menu";
    app.views.render();
  };

  async startTutorial() {
    const app = this.app;
    const { state } = app;

    state.screen = "setup";
    state.mode = "sandbox";
    state.tutorialError = null;
    const attempt = { step: 0 };
    state.tutorial = attempt;
    await app.setup.loadSelectedMap(TUTORIAL_MAP);
    // A newer attempt, or leaving the menu, owns the tutorial now.
    if (state.tutorial !== attempt) return;
    if (
      state.screen === "setup" &&
      state.selectedId === TUTORIAL_MAP &&
      state.mapState?.status === "ready"
    ) {
      this.launch();
      return;
    }
    state.tutorial = null;
    if (state.screen === "setup" && state.mapState?.status === "error") {
      state.tutorialError = state.mapState.message;
      app.views.render();
    }
  }

  /**
   * This device holds a seat in the match: it controls it while it runs and,
   * online, still sees the match as a player once it is over.
   */
  participant(world: Readonly<World>): boolean {
    const { state } = this.app;

    if (!state.session) return false;
    if (state.session.canControl) return true;
    const self = state.session.localPlayerId;
    return state.online !== null && world.players.some((p) => p.id === self);
  }

  /** Which opening each AI played, revealed once the match is over. */
  aiOpenings(world: Readonly<World>): Map<string, AiStrategy> {
    const { state } = this.app;

    const openings = new Map<string, AiStrategy>();
    if (state.online) {
      const room = state.online.room();
      for (const seat of room.seats)
        if (seat.bot)
          openings.set(
            seat.id,
            room.aiStrategy === "random"
              ? randomOpening(world.matchId, seat.slot)
              : room.aiStrategy,
          );
    } else if (state.mode === "skirmish" || state.mode === "watch")
      for (const p of world.players)
        if (state.mode === "watch" || p.id !== state.session?.localPlayerId)
          openings.set(
            p.id,
            p.id === state.session?.localPlayerId
              ? state.firstOpening
              : state.opponentOpening,
          );
    return openings;
  }

  readonly launch = () => {
    const app = this.app;
    const { state, dependencies } = app;

    if (state.launching || state.mapState?.status !== "ready") return;
    state.launching = true;
    state.launchError = null;
    app.views.render();
    try {
      const draw = (choice: OpeningChoice): AiStrategy =>
        choice === "random"
          ? AI_STRATEGIES[
              Math.min(
                AI_STRATEGIES.length - 1,
                Math.floor(
                  (dependencies.random ?? Math.random)() * AI_STRATEGIES.length,
                ),
              )
            ]!
          : choice;
      state.opponentOpening = draw(state.aiStrategy);
      state.firstOpening = draw(state.firstAiStrategy);
      const settings = {
        aiStrategy: state.opponentOpening,
        instantConstruction: dependencies.debug && state.instantConstruction,
        instantResearch: dependencies.debug && state.instantResearch,
        ...(state.mode === "skirmish" || state.mode === "watch"
          ? { powerups: state.powerups }
          : {}),
      };
      const created = dependencies.createSession(
        state.mapState.value,
        state.selectedSlot,
        state.mode,
        settings,
        state.mode === "watch"
          ? { watchStrategies: [state.firstOpening, state.opponentOpening] }
          : undefined,
      );
      this.disposeSession();
      state.session = created;
      state.panel = "inspect";
      state.placement = null;
      state.placementCell = null;
      // The tutorial asks the player to select the brain themselves.
      state.selectedCell = state.tutorial
        ? null
        : (state.mapState.value.spawns.find(
            (spawn) => spawn.slot === state.selectedSlot,
          )?.cellIndex ?? null);
      state.unsubscribe = created.subscribe(() => {
        if (state.screen === "game") app.hud.renderGame();
      });
      state.screen = "game";
      app.views.render();
    } catch (error) {
      state.launchError =
        error instanceof Error ? error.message : "The session could not start.";
    } finally {
      state.launching = false;
      app.views.render();
    }
  };

  gameWorld(): Readonly<World> | null {
    const { state } = this.app;

    return state.session?.view() ?? null;
  }
}
