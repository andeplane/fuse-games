import assert from "node:assert/strict";
import test from "node:test";
import { emptyCareer } from "../src/shared/career-stats.js";
import { combatSection } from "../src/online/stats-combat.js";
import { riderDom } from "./fixtures/rider-dom.js";

test("combat filters exclude hazards and retain the number of uses across opponents", (t) => {
  riderDom(t);
  const stats = emptyCareer();
  const { combat } = stats;
  combat.uses.bomb = 4;
  combat.kills.bomb = 3;
  combat.versus.human.kills.bomb = 1;
  combat.versus.ai.kills.bomb = 2;
  combat.deaths.trail = 1;
  combat.versus.ai.deaths.trail = 1;
  combat.deaths.wall = 2;
  const section = combatSection(stats);
  const summary = () =>
    Array.from(section.querySelectorAll("dd"), (cell) => cell.textContent);
  const rows = () =>
    Array.from(section.querySelectorAll("tr"))
      .slice(1)
      .map((row) =>
        Array.from(row.querySelectorAll("td"), (cell) => cell.textContent),
      );
  assert.deepEqual(summary(), ["Bomb · 3", "Wall · 2", "3 / 3"]);
  assert.deepEqual(rows(), [
    ["Bomb", "3", "0", "0.75 (4 uses)"],
    ["Trail", "0", "1", "—"],
    ["Wall", "0", "2", "—"],
  ]);
  const filter = section.querySelector("select")!;
  function show(value: string) {
    filter.value = value;
    filter.dispatchEvent(new document.defaultView!.Event("change"));
  }
  show("human");
  assert.deepEqual(summary(), ["Bomb · 1", "—", "1 / 0"]);
  assert.deepEqual(rows(), [["Bomb", "1", "0", "0.25 (4 uses)"]]);
  show("ai");
  assert.deepEqual(summary(), ["Bomb · 2", "Trail · 1", "2 / 1"]);
  assert.deepEqual(rows(), [
    ["Bomb", "2", "0", "0.50 (4 uses)"],
    ["Trail", "0", "1", "—"],
  ]);
  show("all");
  assert.deepEqual(summary(), ["Bomb · 3", "Wall · 2", "3 / 3"]);
});
