import assert from "node:assert/strict";
import type { Page, Locator } from "playwright";
import { openTopMenu } from "./top-menu.js";

export async function inside(page: Page, locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const r = await locator.boundingBox(),
    v = page.viewportSize()!;
  assert.ok(
    r &&
      r.x >= -1 &&
      r.y >= -1 &&
      r.x + r.width <= v.width + 1 &&
      r.y + r.height <= v.height + 1,
    `Control outside ${v.width}x${v.height}: ${JSON.stringify(r)}`,
  );
}

async function editMatchSettings(page: Page, dialog: Locator) {
  assert.equal(
    await dialog.locator("select").count(),
    0,
    "match settings use styled choices",
  );
  assert.equal(
    await dialog.getByText("Power", { exact: true }).count(),
    0,
    "powerups belong in submenu",
  );
  await page.getByLabel("Match length").fill("7");
  const aim = page.getByLabel("Bomb aim time (seconds)");
  assert.equal(await aim.inputValue(), "0.4");
  await inside(page, aim);
  await aim.fill("1.2");
  await page
    .getByRole("button", { name: "CONFIGURE POWERUPS", exact: true })
    .click();
  const power = dialog
    .locator("label")
    .filter({ hasText: "Power" })
    .locator("input");
  await power.fill("42");
  const roomSettingsBack = dialog.getByRole("button", {
    name: "Match settings",
    exact: true,
  });
  await inside(page, roomSettingsBack);
  await roomSettingsBack.click();
  assert.equal(
    await page.getByLabel("Match length").inputValue(),
    "7",
    "draft survives submenu navigation",
  );
  assert.equal(
    await aim.inputValue(),
    "1.2",
    "aim time survives submenu navigation",
  );
  await page
    .getByRole("button", { name: "CONFIGURE POWERUPS", exact: true })
    .click();
  assert.equal(await power.inputValue(), "42");
  await dialog
    .getByRole("button", {
      name: "Match settings",
      exact: true,
    })
    .click();
  return { aim, power, roomSettingsBack };
}

type MatchControls = Awaited<ReturnType<typeof editMatchSettings>>;

async function checkInvalidSettings(
  page: Page,
  dialog: Locator,
  { aim, roomSettingsBack }: MatchControls,
) {
  // Settings save on every change, so an invalid value shows its alert at once and leaves storage alone.
  const stored = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem("fuse-riders-room-settings-v2")!),
    );
  await page.getByLabel("Match length").fill("0");
  await dialog
    .getByRole("alert")
    .getByText("Choose a match length from 1 to 20.")
    .waitFor();
  assert.equal((await stored()).length, 7, "match length 0 is not saved");
  await page.getByLabel("Match length").fill("7");
  await dialog
    .getByRole("alert")
    .getByText("Choose", { exact: false })
    .waitFor({ state: "hidden" });
  for (const invalid of ["0", "2.05", "0.125"]) {
    await aim.fill(invalid);
    await dialog
      .getByRole("alert")
      .getByText(
        "Choose a bomb aim time from 0.1 to 2 seconds in steps of 0.05.",
      )
      .waitFor();
  }
  // Off-grid text must survive the powerups submenu and still be rejected, not silently rounded and saved.
  await aim.fill("0.37");
  await page
    .getByRole("button", { name: "CONFIGURE POWERUPS", exact: true })
    .click();
  await roomSettingsBack.click();
  assert.equal(
    await aim.inputValue(),
    "0.37",
    "off-grid aim text survives submenu navigation",
  );
  // A change on the main page while the aim text is off-grid is rejected too, not rounded and saved.
  await page.getByLabel("Match length").fill("7");
  await dialog
    .getByRole("alert")
    .getByText("Choose a bomb aim time from 0.1 to 2 seconds in steps of 0.05.")
    .waitFor();
  assert.equal(
    (await stored()).bombChargeTicks,
    24,
    "off-grid aim time is not saved after submenu navigation",
  );
  await aim.fill("1.2");
  await dialog
    .getByRole("alert")
    .getByText("Choose", { exact: false })
    .waitFor({ state: "hidden" });
  assert.equal((await stored()).bombChargeTicks, 24);
}

async function checkSavedSettings(
  page: Page,
  dialog: Locator,
  { aim, power, roomSettingsBack }: MatchControls,
) {
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: "Match settings", exact: true })
    .click();
  assert.equal(await page.getByLabel("Match length").inputValue(), "7");
  assert.equal(await aim.inputValue(), "1.2", "saved aim time reopens");
  await page
    .getByRole("button", { name: "CONFIGURE POWERUPS", exact: true })
    .click();
  assert.equal(await power.inputValue(), "42");
  await roomSettingsBack.click();
}

async function checkAvatars(page: Page, dialog: Locator) {
  for (const option of await dialog.locator(".avatar-option").all()) {
    await inside(page, option);
    assert.ok(
      await option.evaluate((e) => {
        const text = e.lastElementChild!,
          a = e.getBoundingClientRect(),
          b = text.getBoundingClientRect();
        return (
          b.left >= a.left - 1 &&
          b.right <= a.right + 1 &&
          text.scrollWidth <= text.clientWidth + 1
        );
      }),
      "avatar name clipped",
    );
  }
}

async function checkSound(page: Page, dialog: Locator) {
  await inside(
    page,
    dialog.getByRole("button", { name: "Mute effects", exact: true }),
  );
  for (const name of [/music volume/i, /effects volume/i]) {
    const slider = dialog.getByRole("slider", { name });
    await slider.scrollIntoViewIfNeeded();
    await inside(page, slider);
  }
}

async function openDialog(page: Page, name: string) {
  // Only the bar actions move to the top menu on short viewports.
  if (name === "Player options" || name === "EXIT") await openTopMenu(page);
  await page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible" });
  await inside(page, dialog);
  assert.ok(
    await page
      .locator("dialog[open] :is(.dialog-body,.fui-dialog-body):visible")
      .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    "dialog body horizontal overflow",
  );
  return dialog;
}

async function checkContents(page: Page, dialog: Locator, name: string) {
  if (name === "Match settings") {
    const controls = await editMatchSettings(page, dialog);
    await checkInvalidSettings(page, dialog, controls);
    await checkSavedSettings(page, dialog, controls);
  }
  if (name === "AVATAR") await checkAvatars(page, dialog);
  if (name === "Player options") await checkSound(page, dialog);
}

async function captureAndClose(
  page: Page,
  dialog: Locator,
  options: { tag: string; name: string },
) {
  const { tag, name } = options;
  await page
    .locator("dialog[open] :is(.dialog-body,.fui-dialog-body):visible")
    .evaluate((e) => {
      e.scrollTop = e.scrollHeight;
    });
  await inside(page, dialog.getByRole("button", { name: "Back", exact: true }));
  await page.screenshot({
    path: `artifacts/menu-${tag}-${name === "Player options" ? "audio" : name.replaceAll(" ", "-")}.png`,
  });
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  if (name === "Player options") await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

export async function checkDialogs(page: Page, tag: string) {
  for (const name of ["Match settings", "Player options", "AVATAR", "EXIT"]) {
    const dialog = await openDialog(page, name);
    await checkContents(page, dialog, name);
    await captureAndClose(page, dialog, { tag, name });
  }
}
