import assert from "node:assert/strict";
import type { Page } from "playwright";

export interface Run {
  page: Page;
  name: string;
  viewport: { width: number; height: number };
  initial: { profile: { rating: { value: number } } };
}
export async function checkHistory(
  { page, name, viewport, initial }: Run,
  call: (path: string, init: RequestInit) => Promise<Response>,
) {
  const current = (await (
    await call("/api/me", {
      headers: { Authorization: "Bearer smoke:user0" },
    })
  ).json()) as { profile: { username?: string; name?: string } };
  const expected = `${current.profile.username ?? current.profile.name ?? "Neon Rider"} ${Math.round(initial.profile.rating.value).toLocaleString()} ELO`;
  await page.getByRole("button", { name: expected, exact: true }).waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    ),
    false,
    "signed-in landing fits",
  );
  await page.screenshot({
    path: `artifacts/player-landing-${name}-${viewport.width}.png`,
  });
  await page.getByRole("button", { name: expected, exact: true }).click();
  await page.locator(".rating-chart").waitFor();
  assert.equal(
    await page.locator('[data-testid="elo-value"]').textContent(),
    Math.round(initial.profile.rating.value).toLocaleString(),
  );
  assert.equal(await page.locator(".rating-chart circle").count(), 9);
  assert.equal(
    await page.locator(".stats-primary dd").first().textContent(),
    "8",
  );
  await page
    .getByLabel("Game opponents", { exact: true })
    .selectOption("practice");
  assert.equal(
    await page.locator(".stats-primary dd").first().textContent(),
    "1",
  );
  await page
    .getByLabel("Game opponents", { exact: true })
    .selectOption("human");
  assert.equal(
    await page.locator(".stats-primary dd").first().textContent(),
    "3",
  );
  await page
    .getByLabel("Game opponents", { exact: true })
    .selectOption("mixed");
  assert.equal(
    await page.locator(".stats-primary dd").first().textContent(),
    "4",
  );
  await page.getByLabel("Combat opponent", { exact: true }).selectOption("ai");
  await page.getByText("Weapon & death breakdown", { exact: true }).click();
  assert.match(await page.locator(".stats-content").innerText(), /Bomb/);
  await page.getByLabel("Game opponents", { exact: true }).selectOption("all");
  const overflow = await page
    .locator(".stats-dialog .dialog-body")
    .evaluate((e) => e.scrollWidth > e.clientWidth + 1);
  assert.equal(overflow, false, "no horizontal overflow");
  await page.locator(".stats-dialog .dialog-body").evaluate((e) => {
    e.scrollTop = 0;
  });
  await page.screenshot({
    path: `artifacts/player-stats-${name}-${viewport.width}.png`,
  });
}

export async function checkMatchFeed(
  { page, name, viewport }: Run,
  api: string,
) {
  // Recent matches: everyone's by default, your own one tap away, and each opens into its full results.
  // The first page fails once, and TRY AGAIN recovers it without reopening the dialog.
  let failFeed = true;
  await page.route(`${api}/api/matches*`, (route) => {
    if (!failFeed) return route.fallback();
    failFeed = false;
    return route.fulfill({ status: 503, json: {} });
  });
  await page
    .locator(".stats-tabs")
    .getByRole("button", { name: "MATCHES", exact: true })
    .click();
  await page.getByRole("button", { name: "TRY AGAIN", exact: true }).click();
  await page.locator(".account-match").first().waitFor();
  assert.equal(await page.locator(".account-match").count(), 8);
  assert.equal(
    await page.locator(".account-day h3").first().textContent(),
    "TODAY",
  );
  assert.equal(
    await page
      .locator(".stats-dialog .dialog-body")
      .evaluate((e) => e.scrollWidth > e.clientWidth + 1),
    false,
    "match list fits",
  );
  await page.screenshot({
    path: `artifacts/player-matches-${name}-${viewport.width}.png`,
  });
  await page.getByRole("button", { name: "YOURS", exact: true }).click();
  await page.locator(".account-match").first().waitFor();
  assert.equal(await page.locator(".account-match").count(), 8);
  await page.locator(".account-match-open").first().click();
  await page.locator(".match-recap-report").waitFor();
  assert.match(
    await page.locator(".fui-results-standings").innerText(),
    /YOU/,
    "your seat is marked in an opened match",
  );
  assert.equal(await page.locator(".fui-results-details").isVisible(), true);
  // Measure the rendered report with the same typefaces as the captured frame.
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({
    path: `artifacts/player-match-${name}-${viewport.width}.png`,
  });
  assert.equal(
    await page
      .locator(".stats-dialog .dialog-body")
      .evaluate((e) => e.scrollWidth > e.clientWidth + 1),
    false,
    "opened match fits",
  );
  await page
    .locator(".stats-dialog .dialog-body")
    .getByRole("button", { name: "Matches", exact: true })
    .click();
  await page.locator(".account-match").first().waitFor();
  assert.equal(
    await page.evaluate(() =>
      document.activeElement?.classList.contains("account-match-open"),
    ),
    true,
    "back returns focus to the opened match",
  );
}

export async function checkLeaderboard({ page, name, viewport, initial }: Run) {
  await page
    .locator(".stats-tabs")
    .getByRole("button", { name: "STATS", exact: true })
    .click();
  await page.locator(".stats-finish").first().click();
  await page.locator(".match-recap-report").waitFor();
  await page
    .locator(".stats-tabs")
    .getByRole("button", { name: "LEADERBOARD", exact: true })
    .click();
  await page.locator(".stats-leaderboard").waitFor();
  assert.match(
    await page.locator('.stats-leaderboard tr[data-you="true"]').innerText(),
    new RegExp(Math.round(initial.profile.rating.value).toLocaleString()),
  );
  await page.screenshot({
    path: `artifacts/player-leaderboard-${name}-${viewport.width}.png`,
  });
}

export async function updateAccount({ page, viewport }: Run) {
  await page
    .locator(".stats-tabs")
    .getByRole("button", { name: "STATS", exact: true })
    .click();
  await page.locator(".rating-chart").waitFor();
  await page.getByText("Account settings", { exact: true }).click();
  await page
    .getByLabel("USERNAME", { exact: true })
    .fill(`Rider ${viewport.width}`);
  await page.getByRole("button", { name: "SAVE", exact: true }).click();
  await page
    .getByRole("heading", {
      name: `Rider ${viewport.width}`,
      exact: true,
    })
    .waitFor();
  await page.getByRole("button", { name: "SIGN OUT", exact: true }).click();
  await page
    .getByRole("button", { name: "SIGN IN WITH GOOGLE", exact: true })
    .waitFor();
  assert.equal(await page.locator(".rating-chart").count(), 0);
}
