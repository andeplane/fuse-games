import assert from "node:assert/strict";
import type { Page, Locator } from "playwright";
import { openTopMenu } from "./top-menu.js";
import { smokeTimeout } from "../smoke-timeout.js";

async function inside(page: Page, locator: Locator): Promise<void> {
  const box = await locator.boundingBox(),
    view = page.viewportSize()!;
  assert.ok(
    box &&
      box.x >= -1 &&
      box.y >= -1 &&
      box.x + box.width <= view.width + 1 &&
      box.y + box.height <= view.height + 1,
    `Element outside ${view.width}x${view.height}: ${JSON.stringify(box)}`,
  );
}
export async function assertRecapLayout(page: Page): Promise<{
  champions: number;
  awards: number;
  totals: number;
  rows: number;
  comparisonScrolls: boolean;
}> {
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible" });
  await page.locator(".match-recap-report").waitFor({ state: "visible" });
  assert.ok(
    await page
      .locator("dialog.game-dialog[open]")
      .evaluate((element) => element.classList.contains("recap-dialog")),
    "recap uses the wide dialog variant",
  );
  assert.equal(
    await dialog.getAttribute("aria-label"),
    "Match results",
    "the report announces itself as the results, not the game menu",
  );
  await inside(page, dialog);
  const surface = await dialog.evaluate((element) => {
    const style = getComputedStyle(element),
      box = element.getBoundingClientRect();
    return {
      width: box.width,
      viewport: innerWidth,
      background: style.backgroundColor,
      shadow: style.boxShadow,
      border: style.borderWidth,
    };
  });
  assert.equal(
    surface.width,
    surface.viewport,
    "results span the viewport without side panels",
  );
  assert.equal(
    surface.background,
    "rgba(0, 0, 0, 0)",
    "results have no opaque panel",
  );
  assert.equal(surface.shadow, "none");
  assert.equal(surface.border, "0px");
  const scene = page.locator(".online-arena");
  assert.ok(
    await scene.isVisible(),
    "the actual arena stays visible behind results",
  );
  assert.equal(
    await page.locator("canvas.online-arena, dialog[open] canvas").count(),
    1,
    "results use the existing scene, not a copied canvas",
  );
  assert.ok(
    await scene.evaluate((element) =>
      getComputedStyle(element).filter.includes("blur"),
    ),
    "the scene is blurred for the overview",
  );
  await inside(page, page.getByRole("button", { name: /full stats/ }));
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "document must not scroll horizontally",
  );
  assert.ok(
    await page
      .locator("dialog[open] .dialog-body")
      .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    "dialog body must not scroll horizontally",
  );
  await dialog.getByText("MATCH COMPLETE", { exact: true }).waitFor();
  const champions = await page
    .locator(".fui-results-standings .is-champion")
    .count();
  assert.ok(champions >= 1 && champions <= 5, `champions: ${champions}`);
  assert.equal(
    await page.locator(".fui-results-standings tbody tr").count(),
    6,
  );
  assert.equal(await page.locator(".fui-results-standings .is-you").count(), 1);
  assert.ok(await page.locator(".fui-results-victory h2").textContent());
  assert.ok((await page.locator(".fui-results-feature").count()) >= 1);
  assert.equal(await page.locator(".fui-results-details").isVisible(), false);
  await page
    .getByRole("button", { name: "View full stats ↗", exact: true })
    .click();
  assert.equal(await page.locator(".fui-results-details").isVisible(), true);
  assert.equal(
    await page.locator(".recap-stats-toggle").getAttribute("aria-expanded"),
    "true",
  );
  const awards = await page.locator(".recap-awards .award-card").count(),
    totals = await page.locator(".recap-total").count(),
    rows = await page
      .locator(".comparison-row:not(.comparison-header)")
      .count();
  assert.ok(awards >= 1, "at least one award card");
  assert.equal(totals, 8, "gameplay totals strip");
  assert.equal(rows, 6, "one comparison row per rider");
  await page
    .locator(".comparison-header")
    .getByText("PTS", { exact: true })
    .waitFor();
  assert.equal(
    await page.locator(".comparison-header span").count(),
    11,
    "comparison header columns",
  );
  const comparisonScrolls = await page
    .locator(".recap-comparison")
    .evaluate((element) => element.scrollWidth > element.clientWidth + 1);
  await page
    .getByRole("button", { name: "Hide full stats ↗", exact: true })
    .click();
  assert.equal(await page.locator(".fui-results-details").isVisible(), false);
  return { champions, awards, totals, rows, comparisonScrolls };
}

export async function checkDesktopReplay(
  page: Page,
  {
    viewport,
    tag,
    browserName,
  }: {
    viewport: { width: number; height: number };
    tag: string;
    browserName: string;
  },
) {
  await page
    .getByRole("button", { name: "View full stats ↗", exact: true })
    .click();
  const watch = page.locator(".watch-again").first();
  if (await watch.count()) {
    await watch.click();
    await page.locator(".online-app.replaying").waitFor();
    const playback = await page
      .locator(".online-arena")
      .evaluate((element) => ({
        filter: getComputedStyle(element).filter,
        fit: getComputedStyle(element).objectFit,
      }));
    assert.deepEqual(
      playback,
      { filter: "none", fit: "contain" },
      "WATCH restores a sharp, uncropped arena",
    );
    assert.equal(
      await page.locator(".shared-lobby").isVisible(),
      false,
      "lobby controls do not cover replay",
    );
    console.log(`PASS ${tag} sharp highlight replay`);
    await page
      .getByRole("dialog", { name: "Match results" })
      .waitFor({ timeout: smokeTimeout(20000) });
    await assertRecapLayout(page);
  } else {
    await page
      .getByRole("button", { name: "Hide full stats ↗", exact: true })
      .click();
  }
  await page.setViewportSize({ width: 2000, height: 1100 });
  await assertRecapLayout(page);
  await page.screenshot({
    path: `artifacts/match-recap-${browserName}-ultrawide.png`,
  });
  await page.setViewportSize(viewport);
}

async function openResultsMenu(page: Page, phone: boolean) {
  const tools = page.locator(".mobile-tools-toggle");
  if (!phone || !(await tools.isVisible())) return openTopMenu(page);
  if ((await tools.getAttribute("aria-expanded")) !== "true")
    await tools.click();
  // Showing the phone overlay retires the temporary floating toggle on the next frame.
  // The header owns the lasting control. Let Playwright wait for it to become actionable.
  await page
    .locator(".online-header")
    .getByRole("button", { name: "Open game menu", exact: true })
    .click();
  await page.locator(".fui-top-bar-menu[open]").waitFor();
}

export async function reopenResults(page: Page, tag: string, phone: boolean) {
  const screenshots = [`artifacts/match-recap-${tag}.png`];
  await page.screenshot({ path: screenshots[0]! });
  await page
    .getByRole("button", { name: "View full stats ↗", exact: true })
    .click();
  await page.locator("dialog[open] .dialog-body").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await inside(page, page.getByRole("button", { name: /full stats/ }));
  screenshots.push(`artifacts/match-recap-${tag}-scrolled.png`);
  await page.screenshot({ path: screenshots[1]! });
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  // Every menu is its own dialog (#255): none is left open, and the wide results variant is the results dialog's alone.
  await page.waitForFunction(() => {
    const dialogs = [
      ...document.querySelectorAll<HTMLDialogElement>(
        "dialog.game-dialog:not(.stats-dialog)",
      ),
    ];
    const wide = dialogs.filter((element) =>
      element.classList.contains("recap-dialog"),
    );
    return (
      !dialogs.some((element) => element.open) &&
      wide.length === 1 &&
      wide[0]!.getAttribute("aria-label") === "Match results"
    );
  });
  // RESULTS is a bar action, so it is in the Game menu. A joined phone stays the landscape thirds controller in
  // matchOver, where the bar itself sits behind the ☰ MENU overlay.
  const reopen = page.getByRole("button", { name: "RESULTS", exact: true });
  await openResultsMenu(page, phone);
  await reopen.waitFor({ state: "visible" });
  await reopen.scrollIntoViewIfNeeded(); // the Game menu scrolls on a short phone
  await inside(page, reopen);
  await reopen.click();
  await assertRecapLayout(page);
  assert.equal(
    await page
      .locator("dialog[open] .dialog-body")
      .evaluate((element) => element.scrollTop),
    0,
    "reopening starts at the champions, not where the reader left off",
  );
  screenshots.push(`artifacts/match-recap-${tag}-reopened.png`);
  await page.screenshot({ path: screenshots[2]! });
  return screenshots;
}
