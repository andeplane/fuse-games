import { button, el } from "fuse-ui";
import {
  PATHS,
  UPGRADES,
  actionCost,
  canActBattle,
  type BattleAction,
  type BattleState,
} from "../game/simulation.js";

const CATEGORIES = [
  ["q", "Build"],
  ["w", "Research"],
  ["e", "Upgrades"],
  ["a", "Abilities"],
  ["s", "Towers"],
] as const;
const LABELS = {
  health: "Health",
  attack: "Attack",
  radius: "Radius",
  spawnRate: "Spawn rate",
  speed: "Speed",
  maxParticles: "Particle cap",
  defense: "Defense",
  interestRate: "Interest rate",
};
const RESEARCH_LABELS = {
  territory_income: "Territory income",
  territory_income_rate: "Territory payouts",
  tower_regen: "Tower regeneration",
  tower_range: "Tower range",
  laser_bounce: "Laser bounce",
  laser_overcharge: "Laser overcharge",
  weakness_slow: "Weakness slow",
  weakness_stun: "Weakness stun",
};
type Choice = { label: string; level?: number; action: BattleAction };
/** The map the commands point at: clicks on it pick a tower site. */
export interface CommandMap {
  canvas: HTMLCanvasElement;
  locate(
    clientX: number,
    clientY: number,
  ): { x: number; y: number } | undefined;
}
interface Option {
  button: HTMLButtonElement;
  label: HTMLElement;
  detail: HTMLElement;
}
function availableChoices(
  core: BattleState["cores"][number],
  category: number,
  advanced: boolean,
  site: number,
): Choice[] {
  switch (category) {
    case 0:
      return [
        {
          label: "Build laser tower",
          action: { type: "build", tower: "laser", site },
        },
        {
          label: "Build weakness tower",
          action: { type: "build", tower: "weakness", site },
        },
      ];
    case 1:
      return advanced
        ? PATHS.map((path) => ({
            label: RESEARCH_LABELS[path],
            level: core.paths[path],
            action: { type: "path", path },
          }))
        : [
            {
              label: "Laser tower",
              action: { type: "research", tower: "laser" },
            },
            {
              label: "Weakness tower",
              action: { type: "research", tower: "weakness" },
            },
          ];
    case 2:
      return UPGRADES.map((upgrade) => ({
        label: LABELS[upgrade],
        level: core.upgrades[upgrade],
        action: { type: "upgrade", upgrade },
      }));
    case 3:
      return [
        {
          label: core.research.nuke ? "Launch pulse" : "Research pulse",
          action: { type: "nuke" },
        },
      ];
    default:
      return [
        {
          label: "Upgrade selected tower",
          action: { type: "tower", site },
        },
      ];
  }
}

function updateOptions(
  state: BattleState,
  seat: number,
  choices: Choice[],
  options: Option[],
) {
  choices.forEach(({ label, level, action }, index) => {
    const option = options[index]!;
    const b = option.button;
    const cost = actionCost(state, seat, action);
    const text = [
      ...(level === undefined ? [] : [`Lv ${level}`]),
      ...(Number.isFinite(cost) && cost > 0 ? [`${cost}g`] : []),
    ].join(" · ");
    if (option.label.textContent !== label) option.label.textContent = label;
    if (option.detail.textContent !== text) {
      option.detail.textContent = text;
      b.title = `${index + 1}. ${label}${text ? ` · ${text.replace(/g$/, " gold")}` : ""}`;
    }
    b.setAttribute("aria-disabled", String(!canActBattle(state, seat, action)));
  });
}

function createChoiceGrid(
  doc: Document,
  sites: HTMLElement,
  actions: HTMLElement,
  chooseSite: (index: number) => void,
  apply: (index: number) => boolean,
) {
  const options: Option[] = [];
  let signature = "";
  return function update(
    state: BattleState,
    seat: number,
    category: number,
    site: number,
    choices: Choice[],
  ) {
    const choose = category === 0 || category === 4;
    const nextSignature = JSON.stringify([
      category,
      site,
      state.sites.length,
      choices.map((choice) => [choice.label, choice.action]),
    ]);
    if (signature !== nextSignature) {
      signature = nextSignature;
      const focused = options.findIndex(
        (option) => option.button === doc.activeElement,
      );
      sites.replaceChildren();
      sites.hidden = !choose;
      if (choose) {
        sites.append(el("span", "Site", "", doc));
        state.sites.forEach((_, index) => {
          const b = button(String(index + 1), "", doc);
          b.setAttribute("aria-label", `Tower site ${index + 1}`);
          b.setAttribute("aria-pressed", String(index === site));
          b.onclick = () => chooseSite(index);
          sites.append(b);
        });
      }
      options.length = 0;
      actions.replaceChildren();
      choices.forEach((choice, index) => {
        const b = button("", "fp-command", doc);
        const key = el("kbd", String(index + 1), "", doc);
        const label = el("span", choice.label, "fp-command-label", doc);
        const detail = el("span", "", "fp-command-detail", doc);
        b.append(key, label, detail);
        b.onclick = () => apply(index);
        actions.append(b);
        options.push({ button: b, label, detail });
      });
      if (focused >= 0) options[focused]?.button.focus({ preventScroll: true });
    }
    updateOptions(state, seat, choices, options);
  };
}

function nearestSite(battle: BattleState, map: CommandMap, event: MouseEvent) {
  const point = map.locate(event.clientX, event.clientY);
  if (!point) return -1;
  return battle.sites.findIndex(
    (target) => Math.hypot(target.x - point.x, target.y - point.y) < 1.3,
  );
}

function dispatchKey(
  key: string,
  open: boolean,
  select: (index: number) => void,
  apply: (index: number) => boolean,
) {
  const tab = CATEGORIES.findIndex(([name]) => name === key);
  if (tab >= 0) {
    select(tab);
    return true;
  }
  return open && /^[1-8]$/.test(key) && apply(Number(key) - 1);
}
function selectOnMap(
  map: CommandMap,
  event: MouseEvent,
  battle: BattleState | undefined,
  seat: number,
  open: boolean,
  category: number,
  chooseSite: (n: number) => void,
) {
  if (!battle || seat < 0 || !open || (category !== 0 && category !== 4))
    return;
  const index = nearestSite(battle, map, event);
  if (index >= 0) chooseSite(index);
}
/**
 * The player's commands, laid over the map's lower edge. The categories are a fixed row at the bottom and every
 * command is a cell of a fixed grid, so nothing moves when a level or a price changes.
 */
export function createCommands(
  send: (action: BattleAction) => boolean,
  map: CommandMap,
  doc: Document = document,
) {
  const element = el("div", "", "fp-commands", doc);
  const bar = el("div", "", "fp-command-bar", doc);
  const body = el("div", "", "fp-command-body", doc);
  const sites = el("div", "", "fp-command-sites", doc);
  const researchPage = button("Advanced research", "", doc);
  let advanced = false;
  researchPage.onclick = () => {
    advanced = !advanced;
    render();
  };
  const note = el("p", "", "fp-command-note", doc);
  note.setAttribute("aria-live", "polite");
  const actions = el("div", "", "fp-command-actions", doc);
  const gold = el("span", "", "fp-command-gold", doc);
  const updateGrid = createChoiceGrid(doc, sites, actions, chooseSite, apply);
  let battle: BattleState | undefined,
    seat = -1,
    category = 2,
    site = 0,
    match = "";
  let choices: Choice[] = [];
  let open = true;
  /** Choosing the open category again folds the commands away, leaving the whole map in view. */
  function select(next: number) {
    open = category !== next || !open;
    category = next;
    note.textContent = "";
    render();
  }
  const tabs = CATEGORIES.map(([key, label], index) => {
    const tab = button(label, "", doc);
    tab.title = `${label} (${key.toUpperCase()})`;
    tab.onclick = () => select(index);
    bar.append(tab);
    return tab;
  });
  bar.append(gold);
  body.append(researchPage, sites, actions);
  element.append(note, body, bar);
  function chooseSite(index: number) {
    site = index;
    note.textContent = "";
    render();
  }
  function apply(index: number) {
    const choice = choices[index];
    if (!choice) return false;
    const accepted = send(choice.action);
    note.textContent = accepted
      ? ""
      : "Command unavailable. Check gold, research and site ownership.";
    return true;
  }
  function render() {
    const state = battle;
    element.hidden = !state || seat < 0;
    if (!state || seat < 0) return;
    const core = state.cores[seat];
    if (!core) return;
    tabs.forEach((tab, index) =>
      tab.setAttribute("aria-pressed", String(open && index === category)),
    );
    body.hidden = !open;
    const purse = `${Math.floor(core.gold)} gold`;
    if (gold.textContent !== purse) gold.textContent = purse;
    researchPage.hidden = category !== 1;
    researchPage.textContent = advanced ? "Tower unlocks" : "Advanced research";
    choices = availableChoices(core, category, advanced, site);
    updateGrid(state, seat, category, site, choices);
  }
  map.canvas.addEventListener("click", (event) =>
    selectOnMap(map, event, battle, seat, open, category, chooseSite),
  );
  return {
    element,
    update(state: BattleState, index: number, matchId: string) {
      if (match !== matchId) {
        match = matchId;
        site = 0;
        note.textContent = "";
      }
      battle = state;
      seat = index;
      render();
    },
    key(key: string) {
      if (element.hidden || seat < 0) return false;
      return dispatchKey(key, open, select, apply);
    },
  };
}
