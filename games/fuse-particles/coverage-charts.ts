import assert from "node:assert/strict";
import type { Page } from "playwright";

// Browser component test. Use an independent, seeded battle so the chart assertions
// don't depend on real time, opponent decisions, or the length of the smoke match.
async function openRecap(page: Page) {
  return page.evaluate(async () => {
    const root = "/games/fuse-particles/src/";
    const game = (await import(
      root + "game/simulation.ts"
    )) as typeof import("./src/game/simulation.js");
    const { createBattleCharts } = (await import(
      root + "app/charts.ts"
    )) as typeof import("./src/app/charts.js");
    const battle = game.createBattle(7, "random", [false, false]);
    if (!game.actBattle(battle, 0, { type: "upgrade", upgrade: "health" }))
      throw new Error("Opening health upgrade refused");
    for (let tick = 0; tick < 200; tick++) game.tickBattle(battle);
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", "Match statistics");
    dialog.style.width = "84vw";
    dialog.append(createBattleCharts(battle, ["Ada", "Bo"]));
    document.body.append(dialog);
    dialog.showModal();
    return {
      army: battle.samples.at(-1)!.players.map((p) => p.army),
      strategy: battle.affinities[0],
    };
  });
}

async function checkTimeline(page: Page, army: number[]) {
  const tile = page.getByRole("button", {
    name: "Enlarge Army Size",
    exact: true,
  });
  await tile.press("Enter");
  const view = page.getByRole("dialog", { name: "Army Size", exact: true });
  const time = view.getByRole("slider", { name: "Match time" });
  const end = "0:10, Ada: " + army[0] + ", Bo: " + army[1];
  await time.waitFor();
  assert.equal(await time.getAttribute("aria-valuetext"), end);
  await time.press("Home");
  assert.equal(
    await time.getAttribute("aria-valuetext"),
    "0:00, Ada: 0, Bo: 0",
  );
  const plot = view.locator("canvas");
  const bounds = await plot.boundingBox();
  assert.ok(bounds && bounds.width > 100);
  await plot.hover({ position: { x: bounds.width - 4, y: 20 } });
  assert.equal(await time.getAttribute("aria-valuetext"), end);
  await page.keyboard.press("Escape");
  await view.waitFor({ state: "hidden" });
  await tile.and(page.locator(":focus")).waitFor();
}

export async function checkRecap(page: Page) {
  const { army, strategy } = await openRecap(page);
  assert.ok(
    army.some((units) => units > 0),
    "the recorded army grew",
  );
  await checkTimeline(page, army);
  await page
    .getByRole("button", { name: "Enlarge Strategy Profile — Ada" })
    .click();
  const profile = page.getByRole("dialog", {
    name: "Strategy Profile — Ada",
    exact: true,
  });
  await profile.waitFor();
  assert.equal(await profile.getByRole("slider").count(), 0);
  const labels = ["Balanced", "Rush", "Economy", "Fortress", "Glass", "Tank"];
  assert.deepEqual(
    await profile.getByRole("listitem").allTextContents(),
    labels.map((label, i) => label + " " + strategy![i] + "%"),
  );
  await profile.getByRole("button", { name: "Back", exact: true }).click();
  await profile.waitFor({ state: "hidden" });
}
