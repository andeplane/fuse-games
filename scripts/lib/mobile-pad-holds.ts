import assert from "node:assert/strict";
import type { CDPSession, Locator, Page } from "playwright";
import type { BOTH_ENGINES } from "./browser.js";
import { smokeTimeout } from "../smoke-timeout.js";
type Engine = (typeof BOTH_ENGINES)[number];
interface Pad {
  x: number;
  y: number;
  width: number;
  height: number;
}
const forceHoldTransition = process.env.MOBILE_HOLD_PHASE_RACE === "1";
interface HoldPhase {
  phase: string;
  generation: number;
}

export async function observePhaseChanges(page: Page) {
  // Observe actual phase transitions, including transitions occurring between driver calls.
  await page.addInitScript(() => {
    const state = { phase: "", generation: 0 };
    Reflect.set(window, "__holdPhase", state);
    window.addEventListener("fuse-benchmark", (event) => {
      const snapshot = (event as CustomEvent<{ kind: string; phase: string }>)
        .detail;
      if (snapshot.kind !== "snapshot" || snapshot.phase === state.phase)
        return;
      state.phase = snapshot.phase;
      state.generation++;
    });
  });
}

interface HoldProbe {
  page: Page;
  zones: Locator;
  name: Engine["name"];
  cdp?: CDPSession;
}

async function pressZone({ page, cdp }: HoldProbe, box: Pad) {
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  if (cdp)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
  else {
    await page.mouse.move(x, y);
    await page.mouse.down();
  }
}

async function releaseZone({ page, cdp }: HoldProbe, third: number) {
  if (cdp)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  else await page.mouse.up();
  assert.equal(
    await page.evaluate(() => document.getSelection()?.toString() ?? ""),
    "",
    `releasing the long press on third ${third} selected text`,
  );
}

async function observeHold(
  { page, zones }: HoldProbe,
  third: number,
  initial: HoldPhase,
  forcedTransition: boolean,
) {
  if (forcedTransition)
    await page.waitForFunction(
      (generation) =>
        (Reflect.get(window, "__holdPhase") as HoldPhase).generation !==
        generation,
      initial.generation,
      { timeout: smokeTimeout(20000) },
    );
  // Measure the real hold in the page and return a latched observation. A delayed driver
  // response must not move the sample into another round. 650 ms is the gesture, not a timeout.
  const observation = await zones
    .nth(third)
    .evaluate(async (zone, expectedGeneration) => {
      await new Promise<void>((resolve) => setTimeout(resolve, 650));
      return {
        phaseChanged:
          (Reflect.get(window, "__holdPhase") as HoldPhase).generation !==
          expectedGeneration,
        held: zone.classList.contains("active"),
        selection: document.getSelection()?.toString() ?? "",
      };
    }, initial.generation);
  assert.equal(
    observation.selection,
    "",
    `long press on third ${third} selected text`,
  );
  return observation;
}

async function playingPhase(page: Page) {
  await page.waitForFunction(
    () =>
      Reflect.get(window, "__holdPhase").phase === "playing" &&
      !document.querySelector(".mobile-tools-open"),
    undefined,
    { timeout: smokeTimeout(20000) },
  );
  return page.evaluate(() => Reflect.get(window, "__holdPhase") as HoldPhase);
}

async function holdOnce(
  probe: HoldProbe,
  third: number,
  box: Pad,
  initial: HoldPhase,
  forcedTransition: boolean,
) {
  try {
    await pressZone(probe, box);
    const observation = await observeHold(
      probe,
      third,
      initial,
      forcedTransition,
    );
    if (forcedTransition) {
      assert.equal(
        observation.phaseChanged,
        true,
        "the interrupted hold must be retried",
      );
    }
    if (observation.phaseChanged) {
      console.log(
        `${probe.name}: retry third ${third} after a phase transition`,
      );
      return false;
    }
    assert.ok(
      observation.held,
      `third ${third} must be held during the long press`,
    );
    return true;
  } finally {
    await releaseZone(probe, third);
  }
}

async function checkHoldInPlayingPhase(
  probe: HoldProbe,
  third: number,
  box: Pad,
) {
  let completed = false;
  // Regression mode keeps the first real press down through a phase change.
  let interrupt = forceHoldTransition && third === 0;
  for (let attempt = 0; attempt < 6 && !completed; attempt++) {
    const initial = await playingPhase(probe.page);
    if (initial.phase !== "playing") continue;
    completed = await holdOnce(probe, third, box, initial, interrupt);
    interrupt = false;
  }
  assert.ok(
    completed,
    `third ${third} never completed a 650 ms hold within one playing phase`,
  );
}

export async function checkPadHolds(
  page: Page,
  name: Engine["name"],
  bounds: readonly Pad[],
) {
  // #14: a long press on any third must never select label text or open Copy / Look Up; zones, labels, gate and pill carry the no-select styles.
  await page.waitForFunction(
    () => document.querySelector(".online-notice")?.textContent === "",
  ); // countdown → playing clears held input; press during play
  assert.equal(
    await page
      .locator(".mobile-control-hints")
      .evaluate((element) => getComputedStyle(element).opacity),
    "0",
    "outlines disappear on the first playing frame",
  );

  const zones = page.locator(".online-controls>button");
  const cdp =
    name === "chrome" ? await page.context().newCDPSession(page) : undefined;
  const probe = { page, zones, cdp, name };
  for (const third of [0, 1, 2]) {
    await checkHoldInPlayingPhase(probe, third, bounds[third]!);
  }
}
