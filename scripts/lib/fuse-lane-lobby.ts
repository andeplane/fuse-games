import assert from "node:assert/strict";
import type { Page } from "playwright";

/** Wait for the host's own room state to confirm each choice before selecting the next. */
async function cycleChoice(page: Page, heading: string) {
  const field = page
    .locator("dialog[open] .fl-field")
    .filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
  const current = field.locator('button[aria-pressed="true"]');
  const old = await current.innerText();
  const option = field.locator('button[aria-pressed="false"]').first();
  const next = await option.innerText();
  assert.notEqual(old, next);
  await option.click();
  await current.filter({ hasText: next }).waitFor();
  await field.getByRole("button", { name: old, exact: true }).click();
  await current.filter({ hasText: old }).waitFor();
}

export async function adjustLaneLobby(page: Page) {
  const slots = page.locator(".fl-lobby .fui-room-open-slot");
  const empty = slots.and(page.locator('[data-slot="2"]'));
  const origin = slots.and(page.locator('[data-slot="0"]'));
  const move = { name: "Sit here", exact: true };
  await empty.getByRole("button", move).click();
  await origin.getByRole("button", move).click();
  await empty.getByRole("button", { name: "Add AI", exact: true }).click();
  const bot = empty.locator("button.fl-remove");
  await bot.waitFor();
  const start = page.locator("button.fl-start");
  assert.ok(await start.isEnabled());
  await page.locator(".fui-room-configure").click();
  for (const heading of ["YOUR GOALS", "AI LEVEL", "WEEK LENGTH"])
    await cycleChoice(page, heading);
  await page.keyboard.press("Escape");
  await bot.click();
  await empty.getByRole("button", move).waitFor();
  assert.ok(
    await start.isDisabled(),
    "the room waits for a guest after removing the AI",
  );
}
