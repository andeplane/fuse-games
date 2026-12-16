import type { Page } from "playwright";
import { openPlayOptions, takeHostSeat } from "../main-menu.js";
import { ridersPageUrl } from "../riders-url.js";

/** Join the instrumented Anchor and Pilot pages in one room before a network impairment. */
export async function joinProbeRoom(host: Page, guest: Page, site: string) {
  const entrance = new URL(ridersPageUrl(site));
  entrance.searchParams.set("mute", "");
  entrance.searchParams.set("benchmark", "1");
  entrance.searchParams.set("renderer", "phaser-canvas");
  await host.goto(entrance.href);
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  await takeHostSeat(host, "Anchor");
  // Admission awaits ICE configuration. Let it finish before a parameter-normalizing navigation,
  // otherwise WebKit reports the cancelled fetch as a page error from the departing document.
  await host
    .locator(".room-rider strong")
    .filter({ hasText: "Anchor" })
    .waitFor();
  const invite = new URL(host.url());
  for (const [key, value] of entrance.searchParams)
    invite.searchParams.set(key, value);
  if (host.url() !== invite.href) {
    await host.goto(invite.href);
    await takeHostSeat(host, "Anchor");
  }
  await guest.goto(invite.href);
  await host
    .locator(".room-rider strong")
    .filter({ hasText: "Pilot" })
    .waitFor();
}
