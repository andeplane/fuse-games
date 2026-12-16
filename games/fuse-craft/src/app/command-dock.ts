import { selectionDetails, selectionPortrait } from "./selection-details.js";
import { escapeMarkup as escape } from "./escape-markup.js";
import type { World, Player } from "../engine/types.js";
import {
  dominanceCells,
  isSprout,
  RULES,
  sproutSlots,
} from "../engine/index.js";
import { placementPrompt, type PlacementPreview } from "./placement-preview.js";
import { minimapMarkup } from "../render/minimap.js";
import { TEAM_PALETTES } from "../render/creep.js";
import { POWERUP_STYLE } from "../render/powerup-art.js";
import { TEAM_NAMES } from "./match-report.js";
import { POWERUP_PRESENTATION } from "../engine/powerups.js";
import {
  renderCommands,
  RESEARCH_PRESENTATION,
  BUILD_PRESENTATION,
  type CommandPanel,
} from "./command-card.js";
import type { CraftApplication } from "./app.js";

const INSPECTOR_LABEL: Record<CommandPanel, string> = {
  inspect: "Selected hex",
  build: "Selected hex",
  particles: "Recent activity",
  research: "Research",
  activity: "Recent activity",
};

const COMMAND_LABEL: Record<CommandPanel, string> = {
  inspect: "Commands",
  build: "Build commands",
  particles: "Commands",
  research: "Research commands",
  activity: "Activity commands",
};

export const TEAM_COLORS = TEAM_PALETTES.map((p) => p.glow);
function units(value: number): string {
  return (value / 1000).toFixed(1);
}

/** Territory against the dominance bar, and the network's sprout slots. */
function territoryChips(world: Readonly<World>, player: Player): string {
  const needed = dominanceCells(world);
  const growing = player.queue.filter((j) => j.paid && isSprout(j)).length;
  const rivals = world.players.length > 1;
  return `<div class="territory-chip" title="Cells your connected network claims.${rivals ? ` Hold ${needed} for a minute to win by dominance.` : ""}"><small>TERRITORY</small><strong>⬡ ${player.territory}${rivals ? `<span>/${needed}</span>` : ""}</strong></div><div title="Neurons growing at once; more territory grows more."><small>SPROUTS</small><strong>${growing}/${sproutSlots(player)}</strong></div>`;
}

/** Active powerup buffs with their remaining seconds. */
function buffChips(world: Readonly<World>, player: Player): string {
  return player.buffs
    .filter((b) => b.expiresAt > world.tick)
    .map(
      (b) =>
        `<span class="buff-chip" style="--buff:${POWERUP_STYLE[b.kind].color}" title="${escape(POWERUP_PRESENTATION[b.kind].description)}">${escape(POWERUP_PRESENTATION[b.kind].label.toUpperCase())} ${Math.ceil((b.expiresAt - world.tick) / RULES.ticksPerSecond)}s</span>`,
    )
    .join("");
}

export class CommandDock {
  private readonly app: CraftApplication;

  constructor(app: CraftApplication) {
    this.app = app;
  }

  sideName(world: Readonly<World>, id: string): string {
    return (
      TEAM_NAMES[world.players.find((p) => p.id === id)?.slot ?? 0] ?? "Player"
    );
  }

  private hudMarkup(resources: string, watching: boolean): string {
    const app = this.app;
    const { dependencies, state } = app;

    const layout = watching ? "battle-topbar watch-topbar" : "battle-topbar";
    const debug =
      !watching && dependencies.debug ? '<div class="debug-note"></div>' : "";
    const restart = watching ? "Restart" : "Reset";
    return `<div class="${layout}"><div class="resource-row">${resources}</div><div class="hud-mini"></div>${debug}<div class="session-controls">${app.pages.fullscreenButton()}<button data-action="help" class="secondary" aria-label="How to play" title="How to play">?</button>${state.online ? "" : `<button data-action="reset" class="secondary">${restart}</button>`}</div></div>`;
  }

  private watchMarkup(world: Readonly<World>): string {
    const { state } = this.app;

    const players = [...world.players].sort(
      (a, b) =>
        Number(b.id === state.session?.localPlayerId) -
        Number(a.id === state.session?.localPlayerId),
    );
    const structure = world.structures.find(
      (s) => s.cell === state.selectedCell,
    );
    const selected = structure
      ? `${this.sideName(world, structure.ownerId)} · ${structure.kind.toUpperCase()} · ${structure.hp} HP`
      : state.selectedCell === null
        ? "Select a structure"
        : `HEX ${state.selectedCell}`;
    const resources = players
      .map(
        (p) =>
          `<div><small>${this.sideName(world, p.id).toUpperCase()}</small><strong>◈ ${units(p.biomass)} <span>◇ ${units(p.insight)}</span> <span>⬡ ${p.territory}</span></strong></div>${buffChips(world, p)}`,
      )
      .join("");
    // Online spectators see each seat's name: the local watch openings are
    // whatever the last single-player match used, not this room's.
    const seats = state.online?.room().seats ?? [];
    const cards = players
      .map((p) => {
        const label = state.online
          ? escape(seats.find((seat) => seat.id === p.id)?.name ?? "")
          : escape(
              p.id === state.session?.localPlayerId
                ? state.firstOpening
                : state.opponentOpening,
            );
        const brain = world.structures.find(
          (s) => s.ownerId === p.id && s.kind === "brain",
        );
        return `<button class="watch-player" data-watch-player="${escape(p.id)}" style="--team:${TEAM_COLORS[p.slot]}"><strong>${this.sideName(world, p.id)}${label ? ` · ${label}` : ""}</strong><span>Brain ${brain?.hp ?? 0} HP</span><small>${p.statistics.built} built · ${p.statistics.lost} lost</small></button>`;
      })
      .join("");
    return `${this.hudMarkup(resources, true)}<div class="command-dock watch-dock">${minimapMarkup(world)}<section class="inspector" aria-label="Selected hex"><div class="selection-details"><strong>${escape(selected)}</strong><span>${structure ? (structure.connected ? "Connected to its brain" : "Disconnected") : "Watch either network grow and adapt."}</span><small>Pan, zoom and inspect · Select a player to follow its brain</small></div><button data-action="find-battle" class="secondary" title="Jump to fighting or the nearest opposing networks">Find battle</button></section><nav class="watch-players" aria-label="${state.online ? "Players" : "AI players"}">${cards}</nav></div>`;
  }

  private panelDetails(
    world: Readonly<World>,
    player: Player,
    structure: World["structures"][number] | undefined,
    preview: PlacementPreview | null,
  ): string {
    const { state } = this.app;

    if (state.placement)
      return `<div class="placement-instructions" role="status"><strong>${preview?.upgrading ? "Upgrade neuron to" : "Place"} ${BUILD_PRESENTATION[state.placement].label}</strong><p>Shift: queue more · Esc / S: cancel</p><small>${escape(state.placementMessage || preview?.hint || placementPrompt(state.placement, preview))}</small></div>`;
    switch (state.panel) {
      case "inspect":
      case "build":
        return `${selectionDetails(world, player, state.selectedCell, structure)}<span class="construction-summary">${player.queue.length}/${RULES.queueLimit} queued · builder ${escape(player.worker.mode)}</span>`;
      case "particles":
        return `<div class="command-context"><strong>Particle profile · ${escape(player.particleKind)}</strong><p>Refit at the brain</p><small>Existing particles change on return or departure. Your finite pool stays the same size.</small></div>`;
      case "research":
        return `<div class="command-context"><strong>Research</strong><p>${player.researchJob ? `${RESEARCH_PRESENTATION[player.researchJob.kind].label} · researching` : "Choose an upgrade"}</p><small>${player.research.length ? `Complete: ${player.research.map((r) => RESEARCH_PRESENTATION[r].label).join(", ")}` : "Hover or focus a command for its requirements."}</small></div>`;
      case "activity": {
        const outcomes = state.notices
          .filter((item) => item.playerId === player.id)
          .slice(-3)
          .map(
            (item) =>
              `<li>${escape(item.type)}${item.reason ? ` · ${escape(item.reason)}` : ""}${item.cell !== undefined ? ` at hex ${item.cell}` : ""}</li>`,
          )
          .join("");
        return `<div class="command-context"><strong>Recent activity</strong><ul class="event-list" aria-live="polite">${outcomes || "<li>No recent activity.</li>"}</ul></div>`;
      }
    }
  }

  sidebarMarkup(
    world: Readonly<World>,
    player: Player | undefined,
    watching: boolean,
    preview: PlacementPreview | null,
  ): string {
    const { state, dependencies } = this.app;

    if (watching) return this.watchMarkup(world);
    if (!player) return '<div class="nd-panel">No local player exists.</div>';
    const structure = world.structures.find(
      (item) => item.cell === state.selectedCell,
    );
    const portrait = selectionPortrait(
      world,
      state.selectedCell,
      structure,
      dependencies.sprites,
    );
    const commands = renderCommands(
      world,
      player,
      state.selectedCell,
      state.panel,
      state.commandPage,
      dependencies.sprites,
      state.placement,
    );
    const contextDetail = this.panelDetails(world, player, structure, preview);
    const resources = `<div><small>BIOMASS</small><strong>◈ ${units(player.biomass)}</strong></div><div><small>INSIGHT</small><strong>◇ ${units(player.insight)}</strong></div>${territoryChips(world, player)}${buffChips(world, player)}`;
    return `${this.hudMarkup(resources, false)}
      <div class="command-dock">${minimapMarkup(world)}<section class="inspector" aria-label="${INSPECTOR_LABEL[state.panel]}">${portrait}<div class="selection-details">${contextDetail}</div></section><nav class="command-card" data-panel="${state.panel}" aria-label="${COMMAND_LABEL[state.panel]}">${commands}</nav></div>`;
  }
}
