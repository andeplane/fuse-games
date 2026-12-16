import type { Page } from "playwright";

/** Enter the single-player options through the shared game menu. */
export async function openCraftSetup(page: Page, url: string) {
  await page.goto(url);
  await chooseCraftSetup(page);
}

export async function chooseCraftSetup(page: Page) {
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page
    .getByRole("button", { name: "Single player", exact: true })
    .click();
  await page.locator('[data-action="new-game"]').click();
}
