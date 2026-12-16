import type { Page } from "playwright";
import assert from "node:assert/strict";
import { smokeTimeout } from "../../smoke-timeout.js";
import { readyRoom } from "../ready-room.js";
import {
  type Room,
  type Snapshot,
  PAGE_TIMEOUT_MS,
  watch,
  latest,
  waitPhase,
  RIDER_NAME,
  recording,
  closeRecap,
} from "./online-session.js";
async function enableSharedTV({ host, guest, riders }: Room) {
  await closeRecap(host);
  await host
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await guest.waitForFunction(() =>
    document
      .querySelector(".online-notice")
      ?.textContent?.startsWith("Ready up"),
  );
  await host
    .getByRole("button", { name: "Room settings", exact: true })
    .waitFor({ state: "visible" });
  await host
    .getByRole("button", { name: "Room settings", exact: true })
    .click();
  await host
    .getByRole("radio", { name: "Shared TV + phone controls", exact: true })
    .check(); // saves on change
  await host.getByRole("button", { name: "Back", exact: true }).click();
  const phones = [guest, ...riders].slice(0, 2);
  for (const page of phones)
    await page.locator(".online-arena").waitFor({ state: "hidden" });
  return phones;
}

async function openDisplay({ host, url, browser, errors }: Room) {
  const displayContext = await browser.newContext();
  displayContext.setDefaultTimeout(smokeTimeout(PAGE_TIMEOUT_MS));
  const display = await displayContext.newPage();
  watch(errors, display, "display");
  await recording(display);
  await display.goto(url + "&display=1&benchmark=1");
  await display
    .locator(":is(.online-roster,.fui-room-players):visible")
    .locator(RIDER_NAME)
    .filter({ hasText: "Host" })
    .first()
    .waitFor();
  assert.equal(
    await display
      .getByRole("button", { name: "Room settings", exact: true })
      .isVisible(),
    false,
  );
  await display.locator(".shared-lobby").waitFor({ state: "visible" });
  await display.waitForFunction(() => {
    const image = document.querySelector<HTMLImageElement>(".shared-lobby img");
    return image?.complete && image.naturalWidth > 0;
  });
  await readyRoom(host);
  await display.locator(".shared-lobby").waitFor({ state: "hidden" });
  await display.locator(".online-arena").waitFor({ state: "visible" });
  // Controller phones steer riders the TV simulates: a held left third turns each rider on the display.
  await waitPhase(display, ["playing"], 40000);
  return display;
}

function steer(type: "pointerdown" | "pointerup") {
  const left = document.querySelector<HTMLButtonElement>(
    ".online-controls>button",
  );
  left?.dispatchEvent(
    new PointerEvent(type, {
      pointerId: 7,
      pointerType: "touch",
      bubbles: true,
      clientX: 20,
      clientY: 200,
    }),
  );
}
async function checkController(page: Page, display: Page, index: number) {
  const name = index === 0 ? "Guest" : "Rider 2";
  assert.equal(
    await page.locator(".controller-only").count(),
    1,
    `${name} is a controller-only phone`,
  );
  const before = await latest(display),
    phoneState = await latest(page);
  const rider = before!.players.find(
    (player) => player.id === phoneState!.playerId,
  );
  assert.ok(rider, `${name} rider on the display`);
  const box = await page
    .locator(".online-controls>button")
    .first()
    .boundingBox();
  assert.ok(box);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.evaluate(steer, "pointerdown" as const);
  await display.waitForFunction(
    ([id, angle]) => {
      const list = Reflect.get(window, "__snapshots") as Snapshot[] | undefined;
      const state = list?.at(-1);
      const player = state?.players.find((p) => p.id === id);
      return (
        !!player &&
        (!player.alive || Math.abs(player.angle - (angle as number)) > 0.05)
      );
    },
    [rider.id, rider.angle] as [string, number],
    { timeout: smokeTimeout(15000) },
  );
  await page.evaluate(steer, "pointerup" as const);
}

export async function checkSharedTV(room: Room) {
  const { host } = room;
  const phones = await enableSharedTV(room);
  const display = await openDisplay(room);
  for (const [index, page] of phones.entries())
    await checkController(page, display, index);
  console.log(`Shared TV with ${phones.length} controller phone(s) confirmed`);
  await host
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await display.locator(".shared-lobby").waitFor({ state: "visible" });
}
