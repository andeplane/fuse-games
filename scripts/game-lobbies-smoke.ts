import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, writeFile, mkdir } from "node:fs/promises";
import { launchSelected } from "./lib/browser.js";
import { checkGameMenu } from "./lib/check-game-menu.js";
import { checkSinglePlayer } from "./lib/check-single-player.js";
import { topMenuToggle } from "./lib/top-menu.js";
import type { Page } from "playwright";

/** Check before clicking. Playwright would otherwise scroll the missing action into view. */
async function checkMenuLayout(page: Page, choices: boolean) {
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
async function checkParticlesSetup(page: Page) {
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

async function openCraftMotionPreference(page: Page) {
  await (await topMenuToggle(page)).click();
  await page.getByRole("button", { name: /^player options$/i }).click();
  return page.getByRole("checkbox", { name: /reduced motion/i });
}

async function openVolleyHelp(page: Page) {
  const guide = page.getByRole("dialog", { name: "How to play" });
  await page
    .locator(".fui-room-head")
    .getByRole("button", { name: "How to play", exact: true })
    .click();
  await guide.getByText("A D / ← →", { exact: true }).waitFor();
  await guide.getByText("W / ↑ / SPACE", { exact: true }).waitFor();
  await guide.getByText("JUMP", { exact: true }).waitFor();
  await guide.getByText(/A fourth touch is a fault/).waitFor();
  return guide;
}

/** Real menu → room → admission paths. No injected game state or browser API replacements. */
const base = process.env.ONLINE_URL ?? "http://127.0.0.1:8787/";
const evidence = process.env.SMOKE_SHOTS ?? "artifacts/game-lobbies";
const gamesDir = new URL("../games/", import.meta.url);
// Match Vite's game pages and leave headless engines out of the browser run.
const games = (await readdir(gamesDir, { withFileTypes: true }))
  .filter(
    (entry) =>
      entry.isDirectory() &&
      existsSync(new URL(`${entry.name}/index.html`, gamesDir)),
  )
  .map((entry) => entry.name)
  .sort();
await mkdir(evidence, { recursive: true });
const browser = await launchSelected("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
const results: { game: string; error?: string; ai?: string }[] = [];
try {
  // The Cup launcher shares the menu but has its own columns and featured games.
  const home = await browser.newPage();
  await home.goto(new URL("?home&mute", base).href);
  const front = home.locator(".home-stage");
  const play = front.getByRole("button", { name: "Play", exact: true });
  await play.waitFor();
  await home.evaluate(() => document.fonts.ready);
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 800, height: 360 },
    { width: 1440, height: 900 },
  ]) {
    await home.setViewportSize(viewport);
    const title = await front.locator("h1").boundingBox();
    assert.ok(title && title.x >= 0 && title.x + title.width <= viewport.width);
    const position = await play.boundingBox();
    assert.ok(position && position.y + position.height <= viewport.height);
    if (viewport.width === 360) {
      const nav = await front
        .locator(".fui-main-menu-nav:visible")
        .boundingBox();
      const games = await front.locator(".home-featured").boundingBox();
      assert.ok(nav && games && games.y >= nav.y + nav.height);
    }
    await play.click();
    const host = front.getByRole("button", { name: "Host Party" });
    assert.deepEqual(await host.boundingBox(), position);
    await front
      .getByRole("button", { name: "Join Party" })
      .click({ trial: true });
    await front.getByRole("button", { name: "Single Game" }).click();
    await home.locator(".home-catalogue").waitFor();
    await home.keyboard.press("Escape");
    await host.waitFor();
    await front.getByRole("button", { name: "Back", exact: true }).click();
    await play.waitFor();
  }
  await home.close();
  for (const game of games) {
    if (
      process.env.SMOKE_GAMES &&
      !process.env.SMOKE_GAMES.split(",").includes(game)
    )
      continue;
    const newContext = () =>
      browser.newContext({
        viewport: { width: 1440, height: 1000 },
      });
    let context = await newContext();
    let page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors: string[] = [];
    let step = "menu";
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await page.goto(new URL(`${game}/?mute`, base).href);
      if (game === "fuse-volley") {
        step = "solo team choices";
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
        step = "menu";
      }
      if (game === "fuse-particles") {
        step = "solo setup";
        await checkParticlesSetup(page);
        await page.goto(new URL(`${game}/?mute`, base).href);
        step = "menu";
      }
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
      await menu.getByRole("button", { name: "About", exact: true }).click();
      const about = page.locator("dialog[open]");
      assert.match(await about.innerText(), /Made by the vibe coding gang/);
      assert.match(await about.innerText(), /Sindre Aarsaether/);
      assert.doesNotMatch(await about.innerText(), /bedeho/i);
      await page.keyboard.press("Escape");
      await menu
        .getByRole("button", { name: "How to play", exact: true })
        .click();
      if (game === "fuse-craft") {
        await page.locator('[data-action="back-menu"]').click();
      } else {
        assert.ok(
          (
            await page
              .locator("dialog[open], [role=dialog]:visible")
              .innerText()
          ).length > 60,
        );
        await page.keyboard.press("Escape");
      }
      for (const viewport of [
        { width: 360, height: 800 },
        { width: 800, height: 360 },
        { width: 1440, height: 1000 },
      ]) {
        step = `title and Play menu at ${viewport.width}×${viewport.height}`;
        await page.setViewportSize(viewport);
        const play = await checkMenuLayout(page, false);
        await menu.getByRole("button", { name: "Play", exact: true }).click();
        assert.deepEqual(
          await checkMenuLayout(page, true),
          play,
          "Single player takes Play’s place",
        );
        if (viewport.width !== 1440)
          await menu.getByRole("button", { name: "Back", exact: true }).click();
      }
      step = "single player continuity";
      await checkSinglePlayer(page, game);
      // Solo can remember a player name. Hosting tests start with no identity
      // so the first seat stays open until we exercise the admission form.
      await context.close();
      context = await newContext();
      page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(new URL(`${game}/?mute`, base).href);
      await page.getByRole("button", { name: "Play", exact: true }).click();
      step = "host room";
      await page
        .getByRole("button", { name: "Host room", exact: true })
        .click();
      step = "empty room and QR";
      const room = page.locator(".fui-room-layout");
      await room.waitFor();
      // Fuse Particles prompts for a name when the room opens. Check that the
      // host can dismiss admission and inspect the empty room before joining.
      if (game === "fuse-particles") {
        const admission = room.locator(".fui-slot-admission[open]");
        await admission
          .getByRole("button", { name: "Back", exact: true })
          .click();
        await admission.waitFor({ state: "hidden" });
      }
      await checkGameMenu(page, game);
      const configurationRoom = [
        "cyberfuse",
        "fuse-drivers",
        "fuse-particles",
        "fusemania",
        "elasto-fuse",
        "fuse-front",
        "fuseball",
        "fuse-volley",
        "fusero",
        "incredible-fuse",
      ].includes(game);
      assert.equal(
        (await room.getAttribute("class"))
          ?.split(/\s+/)
          .includes("fui-room-configuration"),
        configurationRoom,
      );
      if (configurationRoom) {
        assert.equal(
          await room
            .locator(
              ".fui-room-invitation .fui-room-seats .fui-room-open-slots",
            )
            .count(),
          1,
        );
        assert.equal(
          await room.locator(".fui-room-players .fui-room-open-slots").count(),
          0,
        );
        for (const width of [360, 844, 1440]) {
          await page.setViewportSize({
            width,
            height: width === 844 ? 390 : 1000,
          });
          assert.ok(
            await room.evaluate((root, viewportWidth) => {
              const seats = root
                .querySelector(".fui-room-seats")!
                .getBoundingClientRect();
              const choices = (
                root.querySelector(".fui-room-configuration-content") ??
                root.querySelector(".fui-room-modes")!
              ).getBoundingClientRect();
              return viewportWidth > 640
                ? seats.right <= choices.left
                : seats.bottom <= choices.top;
            }, width),
            "round choices and seats occupy their intended columns/phone order",
          );
          assert.deepEqual(
            await room.evaluate((root) => {
              const head = root.querySelector(".fui-room-head")!;
              const bounds = head.getBoundingClientRect();
              return [...head.querySelectorAll("button, a")].flatMap(
                (control) => {
                  const rect = control.getBoundingClientRect();
                  return rect.width > 0 &&
                    (rect.left < bounds.left - 1 ||
                      rect.right > bounds.right + 1 ||
                      rect.top < bounds.top - 1 ||
                      rect.bottom > bounds.bottom + 1)
                    ? [
                        {
                          control: control.textContent?.trim(),
                          header: [
                            bounds.left,
                            bounds.top,
                            bounds.right,
                            bounds.bottom,
                          ],
                          button: [
                            rect.left,
                            rect.top,
                            rect.right,
                            rect.bottom,
                          ],
                        },
                      ]
                    : [];
                },
              );
            }),
            [],
            `room header keeps every action inside its visible bounds at ${width}px`,
          );
          if (game === "cyberfuse" || game === "incredible-fuse")
            assert.ok(
              await room
                .locator(".fui-room-head .fui-room-primary-action > button")
                .evaluate(
                  (button) =>
                    button.scrollWidth <= button.clientWidth + 1 &&
                    button.scrollHeight <= button.clientHeight + 1,
                ),
              `the full Start label fits at ${width}px`,
            );
          if (game === "fusemania") {
            assert.equal(
              await room.locator(".fm-picker-play").count(),
              0,
              "header owns the explicit Start action",
            );
            assert.ok(
              await room.evaluate((root) => {
                const tools = root
                  .querySelector(".fm-picker-tools")!
                  .getBoundingClientRect();
                return [...root.querySelectorAll(".fm-picker-pack")].every(
                  (pack) => {
                    const tab = pack.getBoundingClientRect();
                    return (
                      tab.right <= tools.left ||
                      tab.left >= tools.right ||
                      tab.bottom <= tools.top ||
                      tab.top >= tools.bottom
                    );
                  },
                );
              }),
              "song tools never cover pack tabs",
            );
          }
        }
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      if (game === "fuse-particles") {
        // This configuration room previews the host's actual map in its
        // canvas. A settings change must repaint that preview.
        const preview = room.locator(
          ".fp-map-panel .fp-arena[data-shape] canvas",
        );
        const before = await preview.evaluate((canvas) =>
          canvas instanceof HTMLCanvasElement ? canvas.toDataURL() : "",
        );
        assert.ok(before, "the room rendered its map preview");
        await room
          .getByRole("combobox", { name: "Map", exact: true })
          .selectOption("maze");
        await page.waitForFunction((previous) => {
          const canvas = document.querySelector<HTMLCanvasElement>(
            ".fp-map-panel .fp-arena[data-shape] canvas",
          );
          return canvas !== null && canvas.toDataURL() !== previous;
        }, before);
      } else
        await page.waitForFunction(
          () =>
            document.querySelector<HTMLElement>(".fui-room-layout")?.dataset
              .attractState === "running",
        );
      await room
        .locator(".fui-room-count")
        .filter({ hasText: /^0\s*\/\s*\d/ })
        .waitFor();
      if (["fuse-front", "fuseball", "fuse-volley"].includes(game)) {
        const modes = room.locator(".fui-room-modes");
        await modes.waitFor();
        const buttons = modes.getByRole("button");
        // Fuse Volley: DUEL, 2 V 2, 3 V 3 and 2 V 2 V 2; the others have three. Every last mode seats six.
        assert.equal(await buttons.count(), game === "fuse-volley" ? 4 : 3);
        await buttons.last().click();
        await room
          .locator(".fui-room-count")
          .filter({ hasText: "0 / 6" })
          .waitFor();
        await buttons.first().click();
        await room
          .locator(".fui-room-count")
          .filter({ hasText: "0 / 2" })
          .waitFor();
      }
      await room.locator("img.fui-invite-qr").waitFor();
      await page.waitForFunction(() =>
        [
          ...document.querySelectorAll<HTMLImageElement>(
            ".fui-room-layout img.fui-invite-qr",
          ),
        ].some((img) => img.complete && img.naturalWidth > 0),
      );
      await room
        .locator('.fui-room-open-slot[data-slot="1"]')
        .getByRole("button", { name: "Join", exact: true })
        .click();
      const name = room
        .locator(
          'dialog[open] input:not([type="checkbox"]):not([type="radio"])',
        )
        .first();
      await name.fill("Menu Tester");
      step = "host admission";
      await room
        .locator("dialog[open]")
        .getByRole("button", { name: /^Join(?: as player)?$/i })
        .click();
      await page.waitForFunction(() =>
        /^1\s*\//.test(
          document.querySelector(".fui-room-count")?.textContent ?? "",
        ),
      );
      await room
        .locator('.fui-room-open-slot[data-slot="1"].fui-slot-occupied')
        .waitFor();
      if (game === "fuse-volley") {
        step = "volley lobby help";
        const guide = await openVolleyHelp(page);
        await guide.getByRole("button", { name: "Back" }).click();
        await guide.waitFor({ state: "hidden" });
        const guestContext = await browser.newContext({
          viewport: { width: 360, height: 800 },
        });
        try {
          const guest = await guestContext.newPage();
          const invite = new URL("fusevolley/?mute", base);
          invite.searchParams.set(
            "room",
            (await room.locator(".fui-room-code").innerText()).trim(),
          );
          await guest.goto(invite.href);
          const guestGuide = await openVolleyHelp(guest);
          await guest.keyboard.press("Escape");
          await guestGuide.waitFor({ state: "hidden" });
        } finally {
          await guestContext.close();
        }
      }
      if (game === "fuse-craft") {
        step = "guest device preferences";
        const guestContext = await browser.newContext({
          viewport: { width: 360, height: 800 },
        });
        try {
          const guest = await guestContext.newPage();
          const invite = new URL("fusecraft/", base);
          invite.searchParams.set(
            "room",
            (await room.locator(".fui-room-code").innerText()).trim(),
          );
          invite.searchParams.set("mute", "");
          await guest.goto(invite.href);
          await guest.locator(".fui-room-layout").waitFor();
          await checkGameMenu(guest, game);
          const hostMotion = await openCraftMotionPreference(page);
          const before = await hostMotion.isChecked();
          const guestMotion = await openCraftMotionPreference(guest);
          await guestMotion.setChecked(!before);
          await guest.reload();
          await guest.locator(".fui-room-layout").waitFor();
          assert.equal(
            await (await openCraftMotionPreference(guest)).isChecked(),
            !before,
            "guest device remembers its choice after reload",
          );
          assert.equal(
            await hostMotion.isChecked(),
            before,
            "guest motion preference is independent of host",
          );
          await page.keyboard.press("Escape");
          await page.keyboard.press("Escape");
        } finally {
          await guestContext.close();
        }
      }
      if (game === "fusemania") {
        step = "Fusemania guest readiness";
        const guestContext = await browser.newContext({
          viewport: { width: 360, height: 800 },
        });
        try {
          const guest = await guestContext.newPage();
          const invite = new URL("fusemania/", base);
          invite.searchParams.set(
            "room",
            (await room.locator(".fui-room-code").innerText()).trim(),
          );
          invite.searchParams.set("mute", "");
          await guest.goto(invite.href);
          const guestRoom = guest.locator(".fui-room-layout");
          await guestRoom
            .locator('.fui-room-open-slot[data-slot="0"]')
            .getByRole("button", { name: "Join", exact: true })
            .click();
          const form = guestRoom.locator("dialog[open]");
          await form
            .locator('input:not([type="checkbox"]):not([type="radio"])')
            .first()
            .fill("Ready Tester");
          await form
            .getByRole("button", { name: /^Join(?: as player)?$/i })
            .click();
          const ready = guestRoom
            .locator(".fui-room-head")
            .getByRole("button", {
              name: "READY",
              exact: true,
            });
          await ready.waitFor();
          const hostStart = room.locator(".fui-room-head .fm-start");
          await room.locator(".fm-start:disabled").waitFor();
          assert.equal(await ready.getAttribute("aria-pressed"), "false");
          await ready.click();
          const pressed = guestRoom.getByRole("button", {
            name: "READY ✓",
            exact: true,
          });
          await pressed.waitFor();
          assert.equal(await pressed.getAttribute("aria-pressed"), "true");
          await room.locator(".fm-start:enabled").waitFor();
          assert.ok(await hostStart.isEnabled());
          await pressed.click();
          await ready.waitFor();
          await room.locator(".fm-start:disabled").waitFor();
        } finally {
          await guestContext.close();
        }
        await room.locator(".fm-start:enabled").waitFor();
      }
      const settings = room.getByRole("button", {
        name: "Room settings",
        exact: true,
      });
      step = "settings";
      if (await settings.isVisible()) {
        await settings.click();
        const dialog = page.locator("dialog[open]");
        await dialog.waitFor();
        if (game === "cyberfuse")
          await dialog.getByText("Difficulty", { exact: true }).click();
        const select = dialog.locator("select:enabled").first();
        if (await select.count()) {
          const next = await select
            .locator("option")
            .nth(1)
            .getAttribute("value");
          if (next !== null) await select.selectOption(next);
          await page.locator("dialog[open]").waitFor();
        }
        await page.keyboard.press("Escape");
      }
      const ai = room
        .locator('.fui-room-open-slot[data-slot="0"]')
        .getByRole("button", { name: /^Add AI$/i })
        .first();
      step = "AI admission";
      const hasAI =
        (await ai.count()) > 0 &&
        (await ai.isVisible()) &&
        (await ai.isEnabled());
      // #250: Hook's settings/arena transition intermittently makes this AI click
      // non-actionable. Keep its other menu/room checks and every other game's AI flow.
      const quarantineAI =
        game === "hook-havok" &&
        process.env.CI === "true" &&
        process.env.LOBBY_HOOK_AI_QUARANTINE === "1";
      if (hasAI && !quarantineAI) {
        await ai.click();
        await page.waitForFunction(() =>
          /^2\s*\//.test(
            document.querySelector(".fui-room-count")?.textContent ?? "",
          ),
        );
        await room
          .locator('.fui-room-open-slot[data-slot="0"].fui-slot-occupied')
          .waitFor();
      }
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "phone room overflows horizontally",
      );
      if (game === "ball-bros") {
        step = "shared TV controller audio";
        await room.getByRole("checkbox", { name: /shared tv/i }).check();
        await room.getByRole("button", { name: /^start match$/i }).click();
        await page.locator("#app.controller-mode").waitFor();
        await (await topMenuToggle(page)).click();
        const menu = page.getByRole("dialog", { name: /^game menu$/i });
        await menu.getByRole("button", { name: /^player options$/i }).click();
        const options = page.getByRole("dialog", { name: /^player options$/i });
        await options.waitFor();
        assert.equal(
          await options
            .getByRole("slider", { name: /^radio volume$/i })
            .count(),
          0,
          "controller volume is managed on the TV",
        );
        await options.getByRole("button", { name: /^back$/i }).click();
        await menu.getByRole("button", { name: /^radio$/i }).click();
        const radio = page.getByRole("dialog", { name: /^radio$/i });
        await radio
          .getByText("Use the radio on the shared TV.", { exact: true })
          .waitFor();
        assert.equal(
          await radio
            .getByRole("button", {
              name: /^(radio (on|off)|next radio track)$/i,
            })
            .count(),
          0,
          "a controller never drives TV playback",
        );
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
      }
      assert.deepEqual(
        errors,
        [],
        "browser exceptions after menu interactions",
      );
      results.push({
        game,
        ai: quarantineAI
          ? "quarantined under #250"
          : hasAI
            ? "added"
            : "unsupported or unavailable",
      });
      if (quarantineAI)
        console.log(
          "Hook Havok AI admission quarantined under #250; other menu/room checks remain.",
        );
      console.log(`PASS ${game}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({ game, error: `${step}: ${message}` });
      // What the page was showing: a room that fell back to its menu or reported an error says so here, not in the timeout.
      const showing = await page
        .evaluate(() =>
          [
            document.body.className,
            ...[
              ...document.querySelectorAll<HTMLElement>(
                '[data-state="error"], [role="alert"], [role="status"]',
              ),
            ].map((node) => node.textContent?.trim().slice(0, 120)),
          ]
            .filter(Boolean)
            .join(" | "),
        )
        .catch(() => "page gone");
      console.error(
        `FAIL ${game} at ${step}: ${message.slice(0, 350)}\n  page: ${showing}`,
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
await writeFile(`${evidence}/results.json`, JSON.stringify(results, null, 2));
assert.ok(
  results.length > 0 && results.every((result) => !result.error),
  "all game menu and room flows pass",
);
