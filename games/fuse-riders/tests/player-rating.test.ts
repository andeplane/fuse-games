import assert from "node:assert/strict";
import test from "node:test";
import { newRating, type Rating } from "fuse-platform/rating";
import { ratingCard, leaderboardTable } from "../src/online/player-rating.js";
import { riderDom } from "./fixtures/rider-dom.js";

const earlier = Date.UTC(2025, 0, 15, 12);
const history: Rating = {
  games: 3,
  rounds: 2,
  value: 1006,
  peak: 1012,
  points: [
    { at: earlier, match: "legacy", before: 1000, after: 1012 },
    {
      at: earlier + 1000,
      match: "new",
      round: 1,
      opponents: 1,
      before: 1012,
      after: 1006,
    },
    {
      at: earlier + 2000,
      match: "new",
      round: 2,
      opponents: 0,
      before: 1006,
      after: 1006,
    },
  ],
};
const text = (nodes: NodeListOf<Element>) =>
  Array.from(nodes, (n) => n.textContent);

test("a rider without results sees provisional Elo and no invented data points", (t) => {
  riderDom(t);
  const card = ratingCard(newRating());
  assert.equal(
    card.querySelector(".rating-value")?.textContent,
    (1000).toLocaleString(),
  );
  assert.equal(card.querySelector(".rating-rank")?.textContent, "UNRANKED");
  assert.match(card.textContent ?? "", /Provisional/);
  assert.equal(card.querySelector("svg, table, .rating-delta"), null);
  assert.match(
    card.querySelector(".stats-empty")!.textContent!,
    /first signed-in round/,
  );
  assert.ok(leaderboardTable([]).querySelector(".stats-empty"));
});

test("a mobile Elo graph starts before the first result and records zero-change rounds", (t) => {
  riderDom(t, 390);
  const card = ratingCard(history, 7);
  assert.equal(card.querySelector(".rating-rank")?.textContent, "#7 GLOBAL");
  assert.equal(
    card.querySelector(".rating-delta")?.textContent,
    "0 last round",
  );
  const graph = card.querySelector("svg")!;
  assert.equal(graph.getAttribute("viewBox"), "0 0 340 190");
  const dots = Array.from(graph.querySelectorAll("circle"));
  assert.equal(dots.length, 4);
  assert.match(dots[0]!.textContent!, /^Before entry 1/);
  assert.equal(dots[2]!.getAttribute("cy"), dots[3]!.getAttribute("cy"));
  assert.deepEqual(text(card.querySelectorAll("tr td:first-child")), [
    "Round 2 · no signed-in opponent",
    "Round 1",
    "Earlier full game",
  ]);
  assert.deepEqual(text(card.querySelectorAll("tr td:last-child")), [
    "0",
    (-6).toLocaleString(),
    "+12",
  ]);
  assert.equal(
    history.points[0]!.match,
    "legacy",
    "rendering history must not reverse the stored results",
  );
});

test("only other identified riders get a friend action and each profile gets its own public id", (t) => {
  riderDom(t);
  const opened: string[][] = [],
    friends: string[] = [];
  const base = { games: 1, elo: 1000 };
  const table = leaderboardTable(
    [
      { ...base, rank: 1, name: "Pilot", you: true, publicId: "pilot" },
      { ...base, rank: 2, name: "Anchor", publicId: "anchor", rounds: 1 },
      { ...base, rank: 3, name: "Earlier rider" },
    ],
    (id) => {
      friends.push(id);
      return document.createElement("button");
    },
    (id, name) => opened.push([id, name]),
  );
  assert.deepEqual(friends, ["anchor"]);
  assert.deepEqual(text(table.querySelectorAll("tr[data-you] td:last-child")), [
    "0",
    "1",
    "0",
  ]);
  for (const button of table.querySelectorAll<HTMLButtonElement>(
    "button.fui-button",
  ))
    button.click();
  assert.deepEqual(opened, [
    ["pilot", "Pilot"],
    ["anchor", "Anchor"],
  ]);
  assert.equal(
    table.querySelector('tr[data-you="true"] button')?.textContent,
    "Pilot (you)",
  );
});
