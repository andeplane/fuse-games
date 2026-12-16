import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import { showIntermission } from "../src/app/missionBriefing.js";
import { DEFAULT_SETTINGS } from "../src/game/index.js";
import { readMissionPassword } from "../src/progression/index.js";

type Intermission = Parameters<typeof showIntermission>;

function intermission() {
  const { document } = parseHTML("<html><body></body></html>");
  const codes = new Map<string, string>();
  let confirmed: { phase: string; round: number } | undefined;
  const updates: unknown[] = [];
  const store = {
    getItem: (key: string) => codes.get(key) ?? null,
    setItem: (key: string, value: string) => {
      codes.set(key, value);
    },
    removeItem: (key: string) => {
      codes.delete(key);
    },
  };
  const view = {
    store,
    manager: true,
    display: false,
    me: "blue",
    ownSeat: { name: "Blue", slot: 0 },
    accessCode: document.createElement("p"),
    endTitle: document.createElement("h2"),
    next: document.createElement("button"),
    betweenBrief: {
      update(_settings: unknown, options: unknown) {
        updates.push(options);
      },
    },
    runtime: { confirmedFrame: () => confirmed },
  };
  function render(round: number, cooperative = false) {
    const actors = (cooperative ? ["blue", "green"] : ["blue", null]).map(
      (seat) => ({ seat }),
    );
    const frame = { round, loadouts: { blue: [] }, world: { actors } };
    // The presentation reads only the current seats, local kit and confirmed round.
    showIntermission(
      view as unknown as Intermission[0],
      frame as unknown as Intermission[1],
      { ...DEFAULT_SETTINGS, campaign: 1 },
    );
  }
  return {
    view,
    store,
    render,
    updates,
    confirm: (round: number, phase = "between") => {
      confirmed = { phase, round };
    },
  };
}

test("a predicted round can display the next code but only its matching confirmed intermission saves it", () => {
  const { view, store, confirm, render } = intermission();
  render(1);
  assert.equal(view.accessCode.textContent, "Mission password · q4skdb");
  assert.equal(readMissionPassword(store, 1), "");
  confirm(1, "running");
  render(1);
  confirm(2);
  render(1);
  assert.equal(readMissionPassword(store, 1), "");
  confirm(1);
  render(1);
  assert.equal(readMissionPassword(store, 1), "q4skdb");
  confirm(2);
  render(2);
  confirm(1);
  render(1);
  assert.equal(view.accessCode.textContent, "Mission password · q4skdb");
  assert.equal(readMissionPassword(store, 1), "6p6mdb");
});

test("a second seat selects the cooperative code and only the host can advance", () => {
  const { view, store, confirm, render, updates } = intermission();
  confirm(1);
  render(1, true);
  assert.equal(view.accessCode.textContent, "Mission password · u5sahj");
  assert.equal(readMissionPassword(store, 1, 0, true), "u5sahj");
  assert.equal(readMissionPassword(store, 1), "");
  assert.equal(view.next.hidden, false);
  view.manager = false;
  render(1, true);
  assert.equal(view.next.hidden, true);
  assert.deepEqual(updates.at(-1), {
    missionIndex: 1,
    host: false,
    between: true,
    slot: 0,
    cooperative: true,
    personalKit: [],
  });
  view.manager = true;
  view.display = true;
  render(1, true);
  assert.equal(view.next.hidden, true);
});
