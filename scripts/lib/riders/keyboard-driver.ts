import assert from "node:assert/strict";
import type { Browser } from "playwright";
import { newSmokePage } from "../browser.js";
interface Snapshot {
  kind: "snapshot";
  phase: string;
  authorityScope: string;
  tick: number;
  heldMotion?: { left: boolean; right: boolean };
  players: Array<{
    id: string;
    angle: number;
    alive: boolean;
    bombReadyAtTick: number;
    bombChargeStartedTick?: number;
  }>;
}
interface InputSample {
  kind: "input";
  at: number;
  seq: number;
  bomb: boolean;
  bombAction?: string;
  scheduled: boolean;
  intendedTick?: number;
  sent: boolean;
  estimate?: { tick: number };
  baseTick?: number;
  pending: number;
}
export async function openKeyboard(browser: Browser) {
  const page = await newSmokePage(
    browser,
    {
      viewport: { width: 1280, height: 900 },
    },
    15000,
  );
  const errors: string[] = [],
    snapshots: Snapshot[] = [],
    inputs: Array<InputSample & { snapshotTick?: number }> = [];
  page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
  await page.exposeFunction(
    "recordKeyboardSnapshot",
    (s: Snapshot | InputSample) => {
      if (s.kind === "snapshot") snapshots.push(s);
      else if (s.kind === "input")
        inputs.push({ ...s, snapshotTick: snapshots.at(-1)?.tick });
    },
  );
  await page.addInitScript(() => {
    localStorage.setItem(
      "fuse-riders-room-settings-v2",
      JSON.stringify({
        version: 1,
        mode: "devices",
        match: "wins",
        length: 3,
        map: "classic",
        weights: {},
      }),
    );
    window.addEventListener("fuse-benchmark", (event) => {
      void Reflect.get(
        window,
        "recordKeyboardSnapshot",
      )((event as CustomEvent).detail);
    });
  });
  return { page, errors, snapshots, inputs };
}

export type Keyboard = Awaited<ReturnType<typeof openKeyboard>>;
export function observeKeys(
  { page, snapshots, inputs }: Keyboard,
  name: string,
) {
  const latest = () => snapshots.at(-1)!;
  const actor = () => latest().players.find((p) => p.id === "solo")!;
  const wait = async (predicate: () => boolean) => {
    const started = Date.now(),
      deadline = started + 10000,
      fromTick = snapshots.at(-1)?.tick,
      fromCount = snapshots.length;
    while (!predicate()) {
      const now = Date.now();
      if (now >= deadline) {
        const last = snapshots.at(-1);
        console.error(
          `keyboard-smoke ${name}: timed out after ${now - started}ms waiting for ${predicate.toString()} from tick ${fromTick} (snapshot #${fromCount}); last observed:`,
          last
            ? {
                phase: last.phase,
                authorityScope: last.authorityScope,
                tick: last.tick,
                heldMotion: last.heldMotion,
                solo: last.players.find((p) => p.id === "solo"),
                snapshots: snapshots.length,
              }
            : "no snapshots",
        );
        console.error(
          `keyboard-smoke ${name}: last scheduled inputs (snapshotTick = authority tick known when the input was sent):`,
          inputs.slice(-12).map((i) => ({
            seq: i.seq,
            bomb: i.bomb,
            bombAction: i.bombAction,
            scheduled: i.scheduled,
            intendedTick: i.intendedTick,
            sent: i.sent,
            estimateTick:
              i.estimate === undefined
                ? undefined
                : Number(i.estimate.tick.toFixed(2)),
            snapshotTick: i.snapshotTick,
            pending: i.pending,
          })),
        );
      }
      assert.ok(
        now < deadline,
        "timed out waiting for authoritative keyboard outcome",
      );
      await page.waitForTimeout(25);
    }
  };
  return { latest, actor, wait };
}

type Observation = ReturnType<typeof observeKeys>;
export function trialControls(
  { page }: Keyboard,
  { latest, actor, wait }: Observation,
) {
  // Solo play keeps bots and walls live, so the rider can crash during a timed trial on a slow runner
  // (flaky-test epic #250). A death says nothing about steering or cancellation: the trial is redone in a
  // fresh round through the real menu, and only a live rider's outcome is asserted.
  const freshRound = async () => {
    const scope = latest().authorityScope;
    await page
      .getByRole("button", { name: "BACK TO LOBBY", exact: true })
      .click();
    await wait(() => latest().phase === "lobby");
    await page.getByRole("button", { name: "START RACE", exact: true }).click();
    await wait(
      () => latest().phase === "playing" && latest().authorityScope !== scope,
    );
    const playingTick = latest().tick;
    await wait(() => latest().tick >= playingTick + 2);
  };
  const survived = async <T>(
    trial: () => Promise<T | undefined>,
  ): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      const outcome = await trial();
      if (outcome !== undefined) return outcome;
      assert.ok(attempt < 3, "actor died in three consecutive trials");
      await freshRound();
    }
  };
  return { wait, latest, actor, freshRound, survived };
}

export async function turn(
  { page }: Keyboard,
  { latest, actor, wait }: Observation,
  key: string,
  sign: number,
) {
  await page.keyboard.down(key);
  try {
    // Browser event delivery and scheduled simulation input are separate boundaries.
    // Start measuring only once the authority reports this direction as applied.
    await wait(
      () =>
        !actor().alive ||
        (latest().heldMotion?.left === sign < 0 &&
          latest().heldMotion?.right === sign > 0),
    );
    if (!actor().alive) return undefined;
    const before = actor().angle,
      tick = latest().tick,
      scope = latest().authorityScope;
    await wait(() => latest().tick >= tick + 3);
    if (latest().authorityScope === scope && !actor().alive) return undefined;
    assert.equal(latest().phase, "playing", "steering trial must stay in play");
    assert.equal(
      latest().authorityScope,
      scope,
      "steering trial must stay in the same round",
    );
    const delta = Math.atan2(
      Math.sin(actor().angle - before),
      Math.cos(actor().angle - before),
    );
    assert.ok(
      delta * sign > 0.02,
      `${key} must turn authoritative pose: ${delta}`,
    );
    return { key, fromTick: tick, toTick: latest().tick, delta };
  } finally {
    await page.keyboard.up(key);
    await wait(
      () =>
        latest().heldMotion?.left === false &&
        latest().heldMotion?.right === false,
    );
  }
}

export type Controls = ReturnType<typeof trialControls>;
