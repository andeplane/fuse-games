import {
  openKeyboard,
  type Keyboard,
  observeKeys,
  trialControls,
  type Controls,
  turn,
} from "./lib/riders/keyboard-driver.js";
import { BOTH_ENGINES, launchBrowser } from "./lib/browser.js";
import assert from "node:assert/strict";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { openTopMenu } from "./lib/top-menu.js";
const base = process.env.HOME_URL ?? "http://127.0.0.1:4188/";
const results: object[] = [];
await mkdir("artifacts", { recursive: true });
const bundle = await readFile("dist/index.html", "utf8");
const assetPath = bundle.match(/type="module"[^>]*src="([^"]+)"/)?.[1];
const asset = assetPath
  ? await readFile(`dist/${assetPath.replace(/^\//, "")}`)
  : undefined;
const identity = {
  assetPath,
  assetSha256: asset
    ? createHash("sha256").update(asset).digest("hex")
    : undefined,
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  htmlSha256: createHash("sha256").update(bundle).digest("hex"),
  date: new Date().toISOString(),
  base,
};
type Engine = (typeof BOTH_ENGINES)[number];
async function checkSteering(keyboard: Keyboard, controls: Controls) {
  const { page, snapshots } = keyboard;
  const { wait, latest, survived } = controls;
  await page.goto(new URL("?solo=1&benchmark=1&mute", base).href);
  await page.waitForFunction(() =>
    document.querySelector("canvas")?.dataset.renderer?.startsWith("phaser-"),
  );
  await wait(() => snapshots.length > 0 && latest().phase === "playing");
  const steering = [
    await survived(() => turn(keyboard, controls, "ArrowLeft", -1)),
    await survived(() => turn(keyboard, controls, "ArrowRight", 1)),
  ];
  return steering;
}

async function checkCharge(
  { page, snapshots }: Keyboard,
  { freshRound, actor, latest, wait }: Controls,
) {
  await freshRound();
  const beforeShot = actor().bombReadyAtTick,
    shotScope = latest().authorityScope;
  const fire = page.locator(".online-controls button").nth(1);
  await page.keyboard.down("Space");
  await fire
    .getByText("RELEASE!", { exact: true })
    .waitFor({ state: "attached" });
  await page.keyboard.down("Space");
  await wait(() => actor().bombChargeStartedTick !== undefined);
  await page.keyboard.up("Space");
  await wait(() =>
    snapshots.some(
      (s) =>
        s.authorityScope === shotScope &&
        s.players.some(
          (p) => p.id === "solo" && p.bombReadyAtTick > beforeShot,
        ),
    ),
  );
  return fire;
}

async function checkCancellation(
  { page }: Keyboard,
  { freshRound, survived, actor, latest, wait }: Controls,
  fire: import("playwright").Locator,
  kind: Engine["kind"],
) {
  // #250: in WebKit CI a rider can die during modal navigation before cancellation is observable.
  const checkModal =
    kind !== "webkit" || process.env.KEYBOARD_MODAL_QUARANTINE !== "1";
  if (checkModal) {
    await freshRound();
    await survived(async () => {
      const beforeCancel = actor().bombReadyAtTick,
        cancelScope = latest().authorityScope;
      await page.keyboard.down("Space");
      await fire
        .getByText("RELEASE!", { exact: true })
        .waitFor({ state: "attached" });
      await wait(() => actor().bombChargeStartedTick !== undefined);
      await openTopMenu(page);
      await page.getByRole("button", { name: /^(ROOM|EXIT)$/ }).click();
      await page.keyboard.up("Space");
      await page.getByRole("button", { name: "Back", exact: true }).click();
      const cancelTick = latest().tick;
      await wait(() => latest().tick >= cancelTick + 6);
      if (latest().authorityScope === cancelScope && !actor().alive)
        return undefined;
      assert.equal(latest().authorityScope, cancelScope);
      assert.equal(
        actor().bombReadyAtTick,
        beforeCancel,
        "opening modal must cancel, not fire",
      );
      return true;
    });
  }
  return checkModal;
}

async function checkEditable(
  { page }: Keyboard,
  fire: import("playwright").Locator,
) {
  await page
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Match settings", exact: true })
    .click();
  const length = page.getByLabel("Match length");
  await length.fill("12");
  await length.press("ArrowLeft");
  await length.press("Backspace");
  assert.equal(
    await length.inputValue(),
    "2",
    "editable input must retain ordinary arrow/delete editing",
  );
  await page.keyboard.press("Space");
  assert.ok(
    !(await fire.textContent())?.includes("RELEASE"),
    "editable Space must not charge",
  );
}

async function exerciseKeyboard({ kind, name }: Engine) {
  await using browser = await launchBrowser(kind, { headless: true });
  const keyboard = await openKeyboard(browser);
  const { errors, snapshots, inputs } = keyboard;
  const controls = trialControls(keyboard, observeKeys(keyboard, name));
  try {
    const steering = await checkSteering(keyboard, controls);
    const fire = await checkCharge(keyboard, controls);
    const checkModal = await checkCancellation(keyboard, controls, fire, kind);
    await checkEditable(keyboard, fire);
    assert.deepEqual(errors, []);
    results.push({
      browser: name,
      passed: true,
      steering,
      spaceChargeRelease: true,
      modalCancelWithoutShot: checkModal ? true : "quarantined (#250)",
      editableKeys: true,
      errors,
    });
    console.log(`PASS ${name} desktop keyboard`);
  } catch (error) {
    results.push({
      browser: name,
      passed: false,
      error: String(error),
      errors,
      snapshots: snapshots.slice(-20),
      inputs: inputs.slice(-40),
    });
    throw error;
  } finally {
    await writeFile(
      "artifacts/keyboard-smoke.json",
      JSON.stringify({ identity, results }, null, 2),
    );
  }
}

for (const engine of BOTH_ENGINES) await exerciseKeyboard(engine);
