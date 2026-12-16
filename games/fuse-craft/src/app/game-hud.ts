import { escapeMarkup as escape } from "./escape-markup.js";
import type { World } from "../engine/types.js";
import { dominanceCells, RULES, TERRITORY } from "../engine/index.js";
import { updateContent } from "./dom-update.js";
import { createPlayScreen } from "fuse-ui";
import { placementPreview } from "./placement-preview.js";
import { spatialize, type Locate } from "./audio.js";
import { hexCenter } from "../render/board.js";
import { OPENINGS } from "./guide.js";
import { TUTORIAL_STEPS, nextStep, type TutorialContext } from "./tutorial.js";
import { clock } from "./match-report.js";
import type { CraftApplication } from "./app.js";
import { TEAM_COLORS } from "./command-dock.js";

function incomeText(world: Readonly<World>, playerId: string): string {
  const income = { biomass: 0, insight: 0 };
  for (const event of world.outcomes) {
    if (
      event.type === "income" &&
      event.playerId === playerId &&
      event.resource
    )
      income[event.resource] += event.amount ?? 0;
  }
  const perSecond = (milliunits: number) =>
    ((milliunits * RULES.ticksPerSecond) / 1000).toFixed(1);
  return ` · +${perSecond(income.biomass)} ◈ / s · +${perSecond(income.insight)} ◇ / s`;
}

export class GameHud {
  private readonly app: CraftApplication;

  constructor(app: CraftApplication) {
    this.app = app;
  }

  /** The dominance countdown: who holds the dominant share and for how long. */
  private renderDominance(world: Readonly<World>) {
    const app = this.app;
    const { root, state } = app;

    const banner = root.querySelector<HTMLElement>("#dominance-banner");
    if (!banner) return;
    const holder = world.finished
      ? undefined
      : world.players
          .filter((p) => p.alive && p.dominanceSince !== null)
          .sort((a, b) => a.dominanceSince! - b.dominanceSince!)[0];
    banner.hidden = !holder;
    if (!holder) return;
    const left = Math.max(
      0,
      holder.dominanceSince! + TERRITORY.dominanceTicks - world.tick,
    );
    const playing = app.matches.participant(world);
    const you = playing && holder.id === state.session?.localPlayerId;
    banner.style.setProperty("--team", TEAM_COLORS[holder.slot] ?? "#63cfff");
    banner.classList.toggle("yours", you);
    // Spectators get a neutral countdown: nobody watching is being defeated.
    const stake = you ? "victory" : playing ? "defeat" : "a dominance win";
    updateContent(
      banner,
      `<strong>${you ? "You dominate the cortex" : `${escape(app.sidebar.sideName(world, holder.id))} dominates the cortex`}</strong><span>${clock(left)} to ${stake} · ${holder.territory}/${dominanceCells(world)} cells</span>`,
    );
  }

  /** The coach panel: the current step, advanced by what the player has done. */
  private renderCoach(world: Readonly<World>) {
    const { root, state } = this.app;

    const coach = root.querySelector<HTMLElement>("#tutorial-coach");
    root
      .querySelectorAll(".tutorial-target")
      .forEach((element) => element.classList.remove("tutorial-target"));
    if (!coach) return;
    coach.hidden = !state.tutorial || !state.session?.localPlayerId;
    if (!state.tutorial || !state.session?.localPlayerId) return;
    const context: TutorialContext = {
      world,
      playerId: state.session.localPlayerId,
      selectedCell: state.selectedCell,
    };
    state.tutorial = { step: nextStep(state.tutorial.step, context) };
    const index = state.tutorial.step;
    const step = TUTORIAL_STEPS[index]!;
    const last = index === TUTORIAL_STEPS.length - 1;
    updateContent(
      coach,
      `<p class="coach-progress">TUTORIAL · ${index + 1}/${TUTORIAL_STEPS.length}</p><h2>${escape(step.title)}</h2><p>${escape(step.text)}</p>${step.keys ? `<p class="coach-keys">${step.keys.map((k) => `<kbd>${escape(k)}</kbd>`).join(" then ")}</p>` : ""}<div class="button-row">${last ? '<button data-action="tutorial-play" class="primary">Play vs AI</button><button data-action="tutorial-close" class="secondary">Keep exploring</button>' : `${step.done ? "" : '<button data-action="tutorial-next" class="primary">Next</button>'}<button data-action="tutorial-close" class="secondary">Skip tutorial</button>`}</div>`,
    );
    if (step.target)
      root
        .querySelectorAll(step.target)
        .forEach((element) => element.classList.add("tutorial-target"));
  }

  /** Places board sounds relative to what the camera shows. */
  private soundLocator(world: Readonly<World>): Locate | undefined {
    const { root } = this.app;

    const view = root
      .querySelector("#nd-board")
      ?.getAttribute("viewBox")
      ?.split(" ")
      .map(Number);
    if (view?.length !== 4 || view.some((n) => !Number.isFinite(n)))
      return undefined;
    const [x = 0, y = 0, width = 0, height = 0] = view;
    return (cell) =>
      spatialize({ x, y, width, height }, hexCenter(world.map.width, cell));
  }

  private updateNotices(world: Readonly<World>) {
    const { state } = this.app;

    if (world.matchId !== state.noticeMatch || world.tick < state.noticeTick) {
      state.notices = [];
      state.noticeTick = -1;
      state.noticeMatch = world.matchId;
    }
    if (world.tick !== state.noticeTick) {
      state.notices = [
        ...state.notices.filter((e) => e.tick > world.tick - 120),
        ...world.outcomes.filter((e) => e.type !== "income"),
      ].slice(-12);
      state.noticeTick = world.tick;
    }
  }

  private presentRound(world: Readonly<World>, self: string | null) {
    const app = this.app;
    const { root, state } = app;

    // A phone's live match is the whole screen: the board fills it under the resource bar, above the command dock.
    const layout = root.querySelector<HTMLElement>(".game-layout");
    if (layout && layout !== state.playStage) {
      state.playScreen?.destroy();
      state.playStage = layout;
      // Nothing is held down in a match (taps, drags and pinches end on their own), so a turn needs no release.
      state.playScreen = createPlayScreen({ stage: layout });
    }
    state.playScreen?.update(!world.finished);
    if (world.finished) {
      app.shell.matchResults.show(root.querySelector(".game-layout"), world, {
        self,
        room: state.online?.room(),
        openings: new Map(
          [...app.matches.aiOpenings(world)].map(([id, kind]) => [
            id,
            OPENINGS[kind].name,
          ]),
        ),
      });
    } else app.shell.matchResults.clear();
  }

  private updateControls(world: Readonly<World>, playing: boolean) {
    const app = this.app;
    const { state, dependencies, root } = app;

    app.shell.gameMenu.update({
      canLobby: !!state.online?.room().manager,
      spectator: !playing,
      touch: dependencies.touch,
    });
    const boardShell = root.querySelector(".board-shell");
    if (
      boardShell &&
      app.shell.roundControls.element.parentElement !== boardShell
    )
      boardShell.append(app.shell.roundControls.element);
    app.shell.roundControls.update({
      round: world.matchId,
      visible: !world.finished && world.tick < RULES.ticksPerSecond * 8,
      spectator: !playing,
      touch: dependencies.touch,
    });
  }

  private updateReadout(
    sidebar: HTMLElement,
    world: Readonly<World>,
    self: string | null,
  ) {
    const { state } = this.app;

    const rate = sidebar.querySelector<HTMLElement>(".hud-mini");
    if (rate)
      rate.textContent = `${clock(world.tick)}${self !== null ? incomeText(world, self) : state.online ? " · Spectating" : " · AI vs AI"}`;
    const debugNote = sidebar.querySelector<HTMLElement>(".debug-note");
    if (debugNote)
      debugNote.textContent = `DEBUG · grid${world.settings.instantConstruction ? " · instant build" : ""}${world.settings.instantResearch ? " · instant research" : ""} · normal travel`;
  }

  renderGame() {
    const app = this.app;
    const { state, dependencies, root } = app;

    const world = app.matches.gameWorld();
    if (!world) return;
    // Online, the seat stays this device's once the match is over and
    // control ends: it still hears and reads its own victory or defeat.
    const playing = app.matches.participant(world);
    const self = playing ? (state.session?.localPlayerId ?? null) : null;
    dependencies.audio?.present(world, self ?? "", this.soundLocator(world));
    this.updateNotices(world);
    const svg = root.querySelector<SVGSVGElement>("#nd-board");
    const sidebar = root.querySelector<HTMLElement>("#game-sidebar");
    if (!svg || !sidebar) return;
    this.presentRound(world, self);
    const owner = world.players.find(
      (p) => p.id === state.session?.localPlayerId,
    );
    const preview =
      owner && state.placement && state.placementCell !== null
        ? placementPreview(world, owner, state.placement, state.placementCell)
        : null;
    updateContent(
      sidebar,
      app.sidebar.sidebarMarkup(
        world,
        owner,
        !!state.session && !playing,
        preview,
      ),
    );
    this.updateControls(world, playing);
    this.renderCoach(world);
    this.renderDominance(world);
    this.updateReadout(sidebar, world, self);
    app.shell.battlefield.update(svg, world, {
      owner,
      selectedCell: state.selectedCell,
      placement: state.placement,
      preview,
      reducedMotion: state.preferences.reducedMotion,
      edgeScroll: state.preferences.edgeScroll,
    });
  }
}
