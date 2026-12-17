import assert from "node:assert/strict";

import type { Page, CDPSession } from "playwright";
import { openPlayOptions, takeHostSeat } from "./main-menu.js";
import { openTopMenu } from "./top-menu.js";

/** The top bar shows the account directly and puts Friends inside the game menu. */
export async function socialControl(page: Page, kind: "friends" | "account") {
  if (kind === "account") {
    const account = page
      .locator(
        ".fui-top-bar-account:visible, .fui-social > button:first-child:visible",
      )
      .first();
    // Full-screen phone play leaves only the menu button. Friends exposes the same account.
    if (!(await page.locator("html[data-fui-play]").count())) return account;
    await openTopMenu(page);
    await page.getByRole("button", { name: "FRIENDS", exact: true }).click();
    return page
      .getByRole("dialog", { name: "FRIENDS", exact: true })
      .getByRole("button", { name: "SIGN IN", exact: true });
  }
  const friends = page.getByRole("button", { name: "FRIENDS", exact: true });
  const menu = page.getByRole("button", {
    name: "Open game menu",
    exact: true,
  });
  await friends.or(menu).filter({ visible: true }).first().waitFor();
  if (!(await friends.isVisible())) await openTopMenu(page);
  return friends;
}

interface SpireRun {
  game: string;
  origin: string;
  width: number;
}
async function enterSpire(page: Page, { game, origin, width }: SpireRun) {
  await page.goto(new URL(`${game}/?mute&play&touch`, origin).href);
  await page.locator('#status[data-state="ready"]').waitFor();
  await openPlayOptions(page, "single");
  await takeHostSeat(page, "Keeper");
  await page.getByRole("button", { name: "START", exact: true }).click();
  // The full-screen arena hides the status line. Also require the local keeper in the rendered scene.
  await page
    .locator('#status[data-state="playing"]')
    .waitFor({ state: "attached" });
  await page.waitForFunction(() => {
    const data = document.querySelector<HTMLElement>("#scene")?.dataset;
    return (
      !!data?.playerId &&
      (JSON.parse(data.keepers ?? "[]") as { id: string }[]).some(
        (keeper) => keeper.id === data.playerId,
      )
    );
  });
  await openTopMenu(page);
  await page
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Room settings", exact: true })
    .click();
  await page.locator("#map").selectOption("spire");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "RESUME", exact: true }).click();
  await confirmSpire(page, width);
}

async function confirmSpire(page: Page, width: number) {
  const title = page.getByText("NEON SPIRE", { exact: true });
  if (width === 390) {
    // Phone play uses the space for the match mode. Confirm the title belongs
    // to this stage and that the phone HUD itself is visible.
    const stage = page.locator(
      "html[data-fui-play] .play-surface.fui-play-stage",
    );
    await stage.locator("#match-map").and(title).waitFor({ state: "attached" });
    await stage.locator("#match-mode").waitFor();
    await stage.locator("#scene").waitFor();
  } else await title.waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLElement>("#scene")?.dataset.map === "spire",
  );
}

async function closeDuringCharge(
  page: Page,
  cdp: CDPSession,
  thrown: () => Promise<number>,
  width: number,
) {
  async function testDialog(kind: "friends" | "account") {
    await page.locator("#scene").focus();
    const pad = page.locator('[data-pad="bomb"]');
    await pad.scrollIntoViewIfNeeded();
    const box = (await pad.boundingBox())!;
    const point = {
      id: 1,
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    };
    const before: number = await thrown();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
    });
    await page.waitForFunction(
      () =>
        Number(document.querySelector<HTMLElement>("#scene")?.dataset.charge) >
        0,
    );
    const button = await socialControl(page, kind);
    await button.scrollIntoViewIfNeeded();
    const socialBox = (await button.boundingBox())!;
    assert.ok(
      socialBox.y >= 0 && socialBox.y + socialBox.height <= 1100,
      "social controls remain reachable while touch is held",
    );
    // Chromium does not synthesize a button click from a second simultaneous touch.
    // A native mouse click opens the real dialog while the touch pointer stays held.
    await button.click();
    const modal = page.locator("dialog[open]");
    await modal.waitFor();
    // The Game menu may clear a charge before its nested dialog appears.
    // Require the destination as well as an unchanged tally for the entire path.
    if (kind === "account")
      await modal.getByText("SIGN IN WITH GOOGLE", { exact: true }).waitFor();
    else
      await modal
        .getByText("Sign in to add friends", { exact: false })
        .waitFor();
    await page.waitForFunction(
      () =>
        Number(
          document.querySelector<HTMLElement>("#scene")?.dataset.charge,
        ) === 0,
    );
    assert.equal(
      await thrown(),
      before,
      `${kind}: held touch charge cancels without throwing`,
    );
    await page.screenshot({
      path: `artifacts/shared-social/hook-havok-${kind}-held-touch-${width}.png`,
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchCancel",
      touchPoints: [],
    });
    await modal.getByRole("button", { name: "Back", exact: true }).click();
  }
  for (const kind of ["friends", "account"] as const) await testDialog(kind);
}

async function releaseAfterClose(
  page: Page,
  cdp: CDPSession,
  thrown: () => Promise<number>,
) {
  // A fresh ordinary touch release still throws after the dialogs have closed.
  await page.locator('[data-pad="bomb"]').scrollIntoViewIfNeeded();
  const box = (await page.locator('[data-pad="bomb"]').boundingBox())!;
  const before: number = await thrown();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { id: 3, x: box.x + box.width / 2, y: box.y + box.height / 2 },
    ],
  });
  await page.waitForFunction(
    () =>
      Number(document.querySelector<HTMLElement>("#scene")?.dataset.charge) > 0,
  );
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await page.waitForFunction((count: number) => {
    const data = document.querySelector<HTMLElement>("#scene")!.dataset;
    return (
      (
        JSON.parse(data.keepers ?? "[]") as {
          id: string;
          tally: { thrown: number };
        }[]
      ).find((keeper) => keeper.id === data.playerId)?.tally.thrown ===
      count + 1
    );
  }, before);
}

export async function checkCharge(page: Page, scenario: SpireRun) {
  const { game, width } = scenario;
  await enterSpire(page, scenario);

  const cdp = await page.context().newCDPSession(page);
  const thrown = (): Promise<number> =>
    page.locator("#scene").evaluate((element) => {
      const data = (element as HTMLElement).dataset;
      return (
        JSON.parse(data.keepers ?? "[]") as {
          id: string;
          tally: { thrown: number };
        }[]
      ).find((keeper) => keeper.id === data.playerId)!.tally.thrown;
    });

  await closeDuringCharge(page, cdp, thrown, width);
  await releaseAfterClose(page, cdp, thrown);

  await cdp.detach();
  console.log(
    `OK ${game}: held touch charge cancelled by friends/account, normal release throws at ${width}px`,
  );
}
