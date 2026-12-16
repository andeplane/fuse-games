import {
  CORE_HP,
  TICKS_PER_SECOND,
  type BattleState,
} from "../game/simulation.js";
import {
  canvasSurface,
  createTerrainCache,
  TEAM_COLORS,
} from "./battle-terrain.js";
import { paintMote, paintField, paintTeams } from "./battle-paint.js";
import { layoutField } from "./battle-layout.js";
import { mapPoint, turnFor, type Turn } from "./map-turn.js";
import "./arena.css";
export { TEAM_COLORS };
interface TeamReadout {
  row: HTMLElement;
  name: HTMLElement;
  health: HTMLElement;
  fill: HTMLElement;
  army: HTMLElement;
  gold: HTMLElement;
  kills: HTMLElement;
}

function div(className: string): HTMLDivElement {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

function stat(label: string, short: string) {
  const item = document.createElement("span");
  item.className = "fp-arena__stat";
  const value = document.createElement("b");
  const unit = document.createElement("span");
  unit.textContent = label;
  unit.dataset.short = short;
  item.append(value, " ", unit);
  return { item, value };
}

function readout(color: string, owner: number): TeamReadout {
  const row = div("fp-arena__team");
  row.style.setProperty("--fp-team-color", color);
  row.dataset.team = String(owner);
  const name = document.createElement("strong");
  const health = document.createElement("span");
  health.className = "fp-arena__hp";
  const mark = document.createElement("span");
  mark.className = "fp-arena__mark";
  mark.setAttribute("aria-hidden", "true");
  const bar = div("fp-arena__health");
  bar.setAttribute("aria-hidden", "true");
  const fill = document.createElement("span");
  bar.append(fill);
  // Who a number belongs to is never a guess: every count sits in its player's own block, in that player's colour.
  const stats = div("fp-arena__numbers");
  const army = stat("particles", "P");
  const gold = stat("gold", "G");
  const kills = stat("kills", "K");
  stats.append(army.item, gold.item, kills.item);
  row.append(mark, name, health, bar, stats);
  return {
    row,
    name,
    health,
    fill,
    army: army.value,
    gold: gold.value,
    kills: kills.value,
  };
}

function setText(element: HTMLElement, value: string): void {
  if (element.textContent !== value) element.textContent = value;
}

function updateTeams(
  teams: TeamReadout[],
  battle: BattleState,
  own: number,
  names: readonly string[],
  counts: readonly number[],
) {
  teams.forEach((team, index) => {
    const core = battle.cores[index];
    team.row.hidden = !core;
    if (!core) return;
    team.row.classList.toggle("fp-arena__team--own", index === own);
    team.row.classList.toggle("fp-arena__team--out", core.hp <= 0);
    setText(team.name, names[index] ?? `Team ${index + 1}`);
    setText(team.health, `${Math.max(0, Math.ceil(core.hp))} HP`);
    team.fill.style.width = `${Math.max(0, Math.min(1, core.hp / CORE_HP)) * 100}%`;
    setText(team.army, String(counts[index] ?? 0));
    setText(team.gold, String(Math.floor(core.gold)));
    setText(team.kills, String(core.kills));
  });
}

export interface ArenaOptions {
  /** The match view: the map takes all the room its container has, turning on a tall screen. */
  fill?: boolean;
}

export function createArena(options: ArenaOptions = {}) {
  const element = div("fp-arena");
  if (options.fill) element.classList.add("fp-arena--fill");
  const hud = div("fp-arena__hud");
  const clock = document.createElement("time");
  hud.hidden = true;
  const stage = div("fp-arena__stage");
  const { canvas, context } = canvasSurface(2, 1, false);
  canvas.className = "fp-arena__field";
  canvas.setAttribute("aria-label", "Particle battlefield");
  const teams = TEAM_COLORS.map((color, owner) => readout(color, owner));
  for (const { row } of teams) hud.append(row);
  hud.append(clock);
  stage.append(canvas);
  element.append(hud, stage);

  const motes = TEAM_COLORS.map(paintMote);
  const terrainFor = createTerrainCache();
  const surface = { canvas, element, stage, hud };
  let hudSecond = -1;
  let turn: Turn = "none";
  let shown: { cols: number; rows: number } | undefined;
  let commandPanel: HTMLElement | undefined;
  let battlefield = { x: 0, y: 0, width: 1, height: 1 };
  const phone = options.fill
    ? canvas.ownerDocument.defaultView?.matchMedia("(pointer: coarse)")
    : undefined;

  function render(
    battle: BattleState,
    names: readonly string[],
    own = -1,
  ): void {
    shown = battle;
    turn = options.fill
      ? turnFor(
          battle.cols,
          battle.rows,
          stage.clientWidth,
          stage.clientHeight,
          own,
        )
      : "none";
    const layout = layoutField(surface, battle, turn, phone, commandPanel);
    battlefield = layout.battlefield;
    const terrain = terrainFor(battle, layout.terrainPixels);
    paintField(canvas, context, layout, turn, terrain);
    const teamCount = names.length === 0 ? 0 : battle.cores.length;
    hud.hidden = teamCount === 0;
    element.dataset.teams = String(teamCount);
    const counts = paintTeams(context, battle, motes, teamCount);
    if (!teamCount) return;

    element.style.setProperty("--fp-team-count", String(teamCount));
    const seconds = Math.floor(battle.tick / TICKS_PER_SECOND);
    if (seconds !== hudSecond) {
      hudSecond = seconds;
      clock.dateTime = `PT${seconds}S`;
      clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    }
    updateTeams(teams, battle, own, names, counts);
  }

  /** Where on the map a pointer is, in cells, whichever way the map is turned. */
  function locate(clientX: number, clientY: number) {
    if (!shown) return undefined;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return undefined;
    const u =
      ((clientX - rect.x) / rect.width - battlefield.x) / battlefield.width;
    const v =
      ((clientY - rect.y) / rect.height - battlefield.y) / battlefield.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) return undefined;
    return mapPoint(u, v, shown.cols, shown.rows, turn);
  }

  return {
    element,
    canvas,
    render,
    locate,
    setCommandPanel(panel: HTMLElement) {
      commandPanel = panel;
    },
  };
}
