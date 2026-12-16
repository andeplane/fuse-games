import { el } from "fuse-ui";
import { GOAL_NAMES } from "../game/index.js";
import type { Art } from "./art.js";
import { type GoalBar, type ScoreRow } from "./presenter.js";
import { GOAL_ICONS, share, text, pop } from "./screen-text.js";

/** Four goal bars: icon, name, a meter and "value / goal". */
export function createGoalBars(art: Art, className: string) {
  const element = el("div", "", `fl-goals ${className}`);
  const rows = GOAL_NAMES.map((name, index) => {
    const row = el("div", "", "fl-goal"),
      icon = art.element(GOAL_ICONS[index]!, 20),
      label = el("span", name, "fl-goal-name"),
      meter = el("span", "", "fl-goal-meter"),
      fill = el("i"),
      value = el("b", "", "fl-goal-value");
    meter.append(fill);
    row.append(icon, label, meter, value);
    element.append(row);
    return { row, fill, value };
  });
  return {
    element,
    render(goals: readonly GoalBar[]) {
      goals.forEach((goal, index) => {
        const row = rows[index]!;
        row.fill.style.width = `${(share(goal) * 100).toFixed(1)}%`;
        row.row.classList.toggle("met", goal.met);
        text(row.value, `${goal.value}/${goal.goal}`);
      });
    },
  };
}

/** The HUD's goals: four little progress rings with their icon inside and the value under or beside. */
export function createGoalRings(art: Art) {
  const element = el("div", "", "fl-hud-goals");
  const rings = GOAL_NAMES.map((name, index) => {
    const item = el("div", "", "fl-goal-ring"),
      dial = el("span", "", "fl-dial"),
      value = el("b", "");
    dial.append(art.element(GOAL_ICONS[index]!, 18));
    item.append(dial, value);
    item.title = name;
    element.append(item);
    return { item, dial, value, name };
  });
  let owner = "";
  const seen: number[] = [];
  return {
    element,
    /** `who` is whose goals they are: a gain bumps the ring, but a new player's goals simply show. */
    render(goals: readonly GoalBar[], who = "") {
      const same = who === owner;
      owner = who;
      goals.forEach((goal, index) => {
        const ring = rings[index]!;
        const gain = goal.value - (seen[index] ?? goal.value);
        seen[index] = goal.value;
        if (same && gain > 0) pop(ring.item, `+${gain}`, "fl-pop good");
        ring.dial.style.setProperty("--share", share(goal).toFixed(3));
        ring.item.classList.toggle("met", goal.met);
        text(ring.value, `${goal.value}/${goal.goal}`);
        ring.item.setAttribute(
          "aria-label",
          `${ring.name} ${goal.value} of ${goal.goal}`,
        );
      });
    },
  };
}

/** The rivals: a portrait, four tiny goal bars and what they are doing, one chip each. */
export function createStandings(art: Art, className: string) {
  const element = el("div", "", `fl-standings ${className}`);
  element.setAttribute("aria-label", "Rivals");
  const chips = new Map<string, ReturnType<typeof chip>>();
  function chip() {
    const root = el("article", "", "fl-rival"),
      face = el("span", "", "fl-rival-face"),
      name = el("strong", "", "fl-rival-name"),
      state = el("small", "", "fl-rival-state"),
      bars = el("span", "", "fl-rival-bars"),
      fills = GOAL_NAMES.map(() => {
        const bar = el("i"),
          fill = el("b");
        bar.append(fill);
        bars.append(bar);
        return fill;
      });
    const words = el("span", "", "fl-rival-words");
    words.append(name, state);
    root.append(face, words, bars);
    element.append(root);
    return { root, face, name, state, fills };
  }
  return {
    element,
    render(scores: readonly ScoreRow[]) {
      const rivals = scores.filter((score) => !score.you);
      for (const [id, row] of chips)
        if (!rivals.some((score) => score.id === id)) {
          row.root.remove();
          chips.delete(id);
        }
      rivals.forEach((score, index) => {
        let row = chips.get(score.id);
        if (!row) {
          row = chip();
          chips.set(score.id, row);
        }
        row.root.style.setProperty("--player", score.color);
        row.root.style.order = String(index);
        row.root.dataset.corner = String(index);
        row.root.classList.toggle("done", score.done);
        row.root.classList.toggle("away", !score.present);
        if (row.face.dataset.avatar !== score.avatar) {
          row.face.dataset.avatar = score.avatar;
          row.face.replaceChildren(
            art.element(`avatar-${score.avatar}-portrait`, 34),
          );
        }
        text(row.name, score.bot ? `${score.name} · AI` : score.name);
        const state = score.turn || (score.done ? "Done" : "");
        text(
          row.state,
          `${state}${state ? " · " : ""}${Math.round(score.progress * 100)}%`,
        );
        score.goals.forEach((goal, k) => {
          row.fills[k]!.style.width = `${(share(goal) * 100).toFixed(1)}%`;
        });
        row.root.setAttribute(
          "aria-label",
          `${score.name}: ${score.goals.map((goal) => `${goal.name} ${goal.value} of ${goal.goal}`).join(", ")}`,
        );
      });
    },
  };
}
