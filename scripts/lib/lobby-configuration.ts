import assert from "node:assert/strict";
import type { Locator, Page } from "playwright";
async function checkHeader(room: Locator, width: number) {
  assert.deepEqual(
    await room.evaluate((root) => {
      const head = root.querySelector(".fui-room-head")!;
      const bounds = head.getBoundingClientRect();
      return [...head.querySelectorAll("button, a")].flatMap((control) => {
        const rect = control.getBoundingClientRect();
        return rect.width > 0 &&
          (rect.left < bounds.left - 1 ||
            rect.right > bounds.right + 1 ||
            rect.top < bounds.top - 1 ||
            rect.bottom > bounds.bottom + 1)
          ? [
              {
                control: control.textContent?.trim(),
                header: [bounds.left, bounds.top, bounds.right, bounds.bottom],
                button: [rect.left, rect.top, rect.right, rect.bottom],
              },
            ]
          : [];
      });
    }),
    [],
    `room header keeps every action inside its visible bounds at ${width}px`,
  );
}

async function checkRoomWidth(
  page: Page,
  game: string,
  room: Locator,
  width: number,
) {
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
  await checkHeader(room, width);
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
        return [...root.querySelectorAll(".fm-picker-pack")].every((pack) => {
          const tab = pack.getBoundingClientRect();
          return (
            tab.right <= tools.left ||
            tab.left >= tools.right ||
            tab.bottom <= tools.top ||
            tab.top >= tools.bottom
          );
        });
      }),
      "song tools never cover pack tabs",
    );
  }
}

export async function checkRoomConfiguration(
  page: Page,
  game: string,
  room: Locator,
) {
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
        .locator(".fui-room-invitation .fui-room-seats .fui-room-open-slots")
        .count(),
      1,
    );
    assert.equal(
      await room.locator(".fui-room-players .fui-room-open-slots").count(),
      0,
    );
    for (const width of [360, 844, 1440]) {
      await checkRoomWidth(page, game, room, width);
    }
  }
}
export async function checkModes(page: Page, game: string, room: Locator) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  if (game === "fuse-particles") {
    // This configuration room previews the host's actual map in its
    // canvas. A settings change must repaint that preview.
    const preview = room.locator(".fp-map-panel .fp-arena[data-shape] canvas");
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
}

export async function startAdmission(page: Page, room: Locator) {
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
    .locator('dialog[open] input:not([type="checkbox"]):not([type="radio"])')
    .first();
  await name.fill("Menu Tester");
}

export async function checkAdmission(page: Page, room: Locator) {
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
}
