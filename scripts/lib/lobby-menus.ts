import assert from "node:assert/strict";
import type { Locator, Page } from "playwright";
import { checkGameMenu } from "./check-game-menu.js";
import { topMenuToggle } from "./top-menu.js";

/** Check before clicking. Playwright would otherwise scroll the missing action into view. */
export async function checkMenuLayout(page: Page, choices: boolean) {
  const state = await page.locator(".fui-main-menu").evaluate((root) => {
    const nav = root.querySelector(".fui-main-menu-nav:not([hidden])")!;
    const bounds = nav.getBoundingClientRect();
    const pause = root
      .querySelector(".fui-attract-toggle")!
      .getBoundingClientRect();
    const buttons = [...nav.querySelectorAll("button:not([hidden])")];
    const first = buttons[0]!.getBoundingClientRect();
    const back = root.querySelector(".fui-page-head:not([hidden]) .fui-back");
    const required = back
      ? [back, ...buttons.slice(0, 3)]
      : buttons.slice(0, 1);
    return {
      primary: [first.x, first.y, first.width, first.height],
      labels: required.map((button) => button.textContent),
      obscured: required
        .filter((button) => {
          const rect = button.getBoundingClientRect();
          const hit = document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          );
          return (
            rect.top < 0 ||
            rect.left < 0 ||
            rect.bottom > innerHeight ||
            rect.right > innerWidth ||
            !button.contains(hit)
          );
        })
        .map((button) => button.textContent),
      overlap:
        pause.left < bounds.right &&
        pause.right > bounds.left &&
        pause.top < bounds.bottom &&
        pause.bottom > bounds.top,
      overflow:
        root.scrollWidth > root.clientWidth + 1 ||
        document.documentElement.scrollWidth > innerWidth + 1,
    };
  });
  assert.deepEqual(
    state.labels,
    choices ? ["Back", "Single player", "Host room", "Join room"] : ["Play"],
  );
  assert.deepEqual(
    state.obscured,
    [],
    "first-view menu controls must be fully visible and clickable",
  );
  assert.equal(state.overlap, false, "background toggle overlaps menu actions");
  assert.equal(state.overflow, false, "menu overflows horizontally");
  return state.primary;
}

/** Solo uses an opponent picker. Keep it clear of the map controls and preview. */
export async function checkParticlesSetup(page: Page) {
  const menu = page.locator(".fui-main-menu");
  await menu.getByRole("button", { name: "Play", exact: true }).click();
  await menu
    .getByRole("button", { name: "Single player", exact: true })
    .click();
  const room = page.locator(".fui-room-layout");
  const opponents = room.locator(".fp-solo-setup fieldset");
  await opponents.getByRole("button", { name: "2", exact: true }).click();
  await room.locator(".fp-solo-cores li:visible").nth(2).waitFor();
  await room.locator(".fp-map-choice").selectOption("hourglass");
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [320, 700],
    [360, 800],
    [641, 800],
    [800, 360],
    [1440, 1000],
  ] as const) {
    await page.setViewportSize({ width, height });
    const geometry = await room.evaluate((root) => {
      const map = root.querySelector(".fp-map-tools")!.getBoundingClientRect();
      const players = root
        .querySelector(".fp-solo-setup fieldset")!
        .getBoundingClientRect();
      const preview = root
        .querySelector(".fp-map-panel")!
        .getBoundingClientRect();
      const select = root.querySelector("select.fp-map-choice")!;
      const choice = select.getBoundingClientRect();
      const refresh = root
        .querySelector(".fp-map-tools button")!
        .getBoundingClientRect();
      const style = getComputedStyle(select);
      const context = document.createElement("canvas").getContext("2d")!;
      context.font = style.font;
      const labelWidth =
        context.measureText("Hourglass").width +
        parseFloat(style.paddingLeft) +
        parseFloat(style.paddingRight) +
        18;
      const controls = [
        ...root.querySelectorAll("button, .fui-slot-label, .fui-page-title"),
      ].filter((node) => node.getBoundingClientRect().width);
      return {
        gap: map.top - players.bottom,
        previewGap:
          innerWidth <= 640
            ? preview.top - map.bottom
            : preview.left - map.right,
        alignment: Math.abs(players.top - preview.top),
        top: Math.abs(choice.top - refresh.top),
        fits: choice.width >= labelWidth,
        height: [choice.height, refresh.height],
        clipped: controls
          .filter(
            (node) =>
              node.scrollWidth > node.clientWidth + 1 ||
              node.scrollHeight > node.clientHeight + 1,
          )
          .map((node) => node.textContent),
        horizontalScroll: root.scrollWidth > root.clientWidth + 1,
      };
    });
    assert.ok(geometry.gap >= 12, "leave space between the players and map");
    assert.ok(geometry.previewGap >= 12, "leave space before the preview");
    if (width > 640)
      assert.ok(
        geometry.alignment < 1,
        "the opponent picker aligns with the preview",
      );
    assert.ok(geometry.top < 1, "the map controls stay on one line");
    assert.ok(geometry.fits, `Hourglass fits at ${width}px`);
    assert.deepEqual(geometry.height, [44, 44]);
    assert.deepEqual(geometry.clipped, []);
    assert.equal(geometry.horizontalScroll, false);
  }
  await room.getByRole("button", { name: "New map", exact: true }).click();
  await room.getByRole("button", { name: /^start match$/i }).click();
  await page.locator('.fuseParticles-room[data-phase="running"]').waitFor();
}

export async function checkVolleyChoices(
  page: Page,
  { game, base }: { game: string; base: string },
) {
  await page.goto(new URL("fusevolley/?mute&solo=1&mode=2v2", base).href);
  await page.locator(".fv-stage").waitFor();
  await (await topMenuToggle(page)).click();
  await page.getByRole("button", { name: /^back to lobby$/i }).click();
  const seats = page.locator(".fui-room-solo .fui-room-open-slot");
  for (const slot of [1, 2]) {
    await seats
      .nth(slot)
      .getByRole("button", { name: /^remove (bot|ai)$/i })
      .click();
  }
  for (const slot of [1, 2]) {
    await seats
      .nth(slot)
      .getByRole("button", { name: /^move here$/i })
      .waitFor();
    assert.ok(
      await seats
        .nth(slot)
        .getByRole("button", { name: /^add ai$/i })
        .isVisible(),
    );
  }
  await page.goto(new URL(`${game}/?mute`, base).href);
}

export async function checkAttract(page: Page, game: string) {
  const menu = page.locator(".fui-main-menu");
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLElement>(".fui-main-menu")?.dataset
        .attractState === "running",
  );
  assert.ok(
    await menu.locator(".fui-attract canvas, .fui-attract svg").count(),
    "real gameplay renderer is present",
  );
  const firstTick = await menu.getAttribute("data-attract-tick");
  await page.waitForFunction(
    (first) =>
      document.querySelector<HTMLElement>(".fui-main-menu")?.dataset
        .attractTick !== first,
    firstTick,
  );
  assert.equal(
    await menu.getByRole("button", { name: /^player options$/i }).count(),
    0,
    "The top-right Game menu owns device preferences",
  );
  await checkGameMenu(page, game);
  await menu
    .getByRole("button", { name: "Pause background", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLElement>(".fui-main-menu")?.dataset
        .attractState === "paused",
  );
  await menu
    .getByRole("button", { name: "Play background", exact: true })
    .click();
  return menu;
}

export async function checkAboutAndHelp(
  page: Page,
  game: string,
  menu: Locator,
) {
  await menu.getByRole("button", { name: "About", exact: true }).click();
  const about = page.locator("dialog[open]");
  assert.match(await about.innerText(), /Made by the vibe coding gang/);
  assert.match(await about.innerText(), /Sindre Aarsaether/);
  assert.doesNotMatch(await about.innerText(), /bedeho/i);
  await page.keyboard.press("Escape");
  await menu.getByRole("button", { name: "How to play", exact: true }).click();
  if (game === "fuse-craft") {
    await page.locator('[data-action="back-menu"]').click();
  } else {
    assert.ok(
      (await page.locator("dialog[open], [role=dialog]:visible").innerText())
        .length > 60,
    );
    await page.keyboard.press("Escape");
  }
}
