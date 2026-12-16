import type { Page } from "playwright";
import assert from "node:assert/strict";
import { smokeTimeout } from "../../smoke-timeout.js";
import { readyRoom } from "../ready-room.js";
import {
  type Room,
  type Snapshot,
  PAGE_TIMEOUT_MS,
  ROUND_TIMEOUT_MS,
  latest,
  waitPhase,
  RIDER_NAME,
  closeRecap,
} from "./online-session.js";
// A rematch keeps the refresh checks inside a running match whichever rider won three rounds first.
const ensurePlaying = async (host: Page) => {
  if ((await latest(host))!.phase === "matchOver") {
    await host
      .getByRole("button", { name: "READY FOR REMATCH", exact: true })
      .first()
      .waitFor();
    await readyRoom(host);
  }
  await waitPhase(host, ["playing"], 60000);
};
// Guest refresh mid-round: a reload comes back into the running match with the seat it held, without the join card.
// The seat is read from the runtime's own snapshots and from the roster text the page keeps current whether or not
// the layout shows it: the phone play layout hides the roster, so a wait on visible roster text only ended when the
// match did. Back means listed in the recovered world and no longer marked offline. A recovered world that does not
// list this rider, with the join card up, is the rider pruned at a round boundary that fell inside the reload.
const landed = (guest: Page, cardCounts: boolean) =>
  guest.waitForFunction(
    (cardCounts) => {
      const list = Reflect.get(window, "__snapshots") as Snapshot[] | undefined;
      const state = list?.at(-1);
      if (!state || state.phase === "lobby") return false;
      if (state.players.some((player) => player.id === state.playerId))
        return [
          ...document.querySelectorAll(".online-roster .online-score-name"),
        ].some((name) => /^Guest(?! · offline)/.test(name.textContent ?? ""))
          ? "seated"
          : false;
      return cardCounts &&
        document.querySelector(".room-join")?.getClientRects().length
        ? "pruned"
        : false;
    },
    cardCounts,
    { timeout: smokeTimeout(PAGE_TIMEOUT_MS) },
  );
async function nextRound(host: Page) {
  const rejoined = (await latest(host))!;
  for (const deadline = Date.now() + smokeTimeout(ROUND_TIMEOUT_MS); ;) {
    await ensurePlaying(host);
    const running = (await latest(host))!;
    if (
      running.phase === "playing" &&
      (running.round !== rejoined.round || running.matchId !== rejoined.matchId)
    )
      return running;
    assert.ok(Date.now() < deadline, "the next round never started");
    await host.waitForTimeout(100);
  }
}
async function reloadGuest({ guest, host }: Room) {
  await ensurePlaying(host);
  let running = await latest(host);
  // Absent riders leave at round progression and come back through the join card, so a reload that straddles a round
  // boundary legitimately loses the seat, and idle riders crash often enough that one does. That outcome must not be
  // able to stand in for the proof: after a pruned rejoin the guest reloads again at the start of the next round, with
  // a whole round ahead of it, and only a kept seat passes. A second boundary inside a reload earns one more attempt.
  for (let attempt = 1; ; attempt++) {
    await guest.reload();
    if ((await (await landed(guest, true)).jsonValue()) === "seated") break;
    const pruned = (await latest(guest))!;
    assert.ok(
      pruned.round !== running!.round || pruned.matchId !== running!.matchId,
      "a guest that reloads inside one round keeps its seat without the join card",
    );
    assert.ok(
      attempt < 3,
      "three reloads in a row lost the seat: a reload does not keep it",
    );
    // A pruned seat is taken again by the device itself: a reload is an arrival, so there is nothing to fill in and
    // nothing to press — it only has to land.
    await landed(guest, false);
    console.log(
      `Guest seat pruned at a round boundary (reload ${attempt}); seated itself again, reloading`,
    );
    running = await nextRound(host);
  }
  // The seat is proven above whatever the layout shows; the phone must also be able to see it. A refreshed phone starts
  // with its tools closed and the roster lives behind MENU during play.
  await waitPhase(guest, ["playing"]);
  await guest.locator(".mobile-tools-toggle").click();
  await guest
    .locator(".online-roster:visible")
    .locator(RIDER_NAME)
    .filter({ hasText: "Guest" })
    .first()
    .waitFor();
  const afterGuest = await latest(guest);
  assert.equal(
    afterGuest!.matchId,
    running!.matchId,
    "the guest rejoined the running match",
  );
  await guest.locator(".mobile-tools-toggle").click();
  console.log("Guest refresh mid-round confirmed");
}
async function reloadCreator(host: Page) {
  // Creator refresh mid-round: the creator recovers the running world from a peer instead of opening a fresh lobby.
  await ensurePlaying(host);
  const beforeHost = await latest(host);
  await host.reload();
  await host
    .locator(":is(.online-roster,.fui-room-players):visible")
    .locator(RIDER_NAME)
    .filter({ hasText: "Guest" })
    .first()
    .waitFor();
  await host.waitForFunction(
    () => {
      const list = Reflect.get(window, "__snapshots") as Snapshot[] | undefined;
      const state = list?.at(-1);
      return !!state && state.phase !== "lobby";
    },
    undefined,
    { timeout: smokeTimeout(PAGE_TIMEOUT_MS) },
  );
  const afterHost = await latest(host);
  assert.equal(
    afterHost!.matchId,
    beforeHost!.matchId,
    "the creator rejoined the running match",
  );
  assert.ok(afterHost!.tick > beforeHost!.tick);
  await host
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .waitFor({ state: "visible" });
  console.log("Creator refresh mid-round confirmed");
}

async function resetRoom({ host, guest }: Room) {
  await closeRecap(host);
  await host
    .getByRole("button", { name: "Room settings", exact: true })
    .click();
  await host.getByLabel("Match length").fill("2"); // saves on input
  await host.getByRole("button", { name: "Back", exact: true }).click();
  await host
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  // Back in the lobby a joined phone shows the lobby screen with the riders and the wait explained, not the controller (#134).
  await guest.waitForFunction(() =>
    document
      .querySelector(".online-notice")
      ?.textContent?.startsWith("Ready up"),
  );
  await guest.locator(".phone-lobby").waitFor();
  assert.equal(
    await guest.locator(".mobile-play").count(),
    0,
    "a joined phone in the lobby is a lobby screen",
  );
  await guest
    .locator(".fui-room-players")
    .locator(RIDER_NAME)
    .filter({ hasText: "Guest" })
    .first()
    .waitFor();
  console.log("Settings/reset confirmed");
}

async function checkLobbyReloads({ host, guest }: Room) {
  await guest.reload();
  // A lobby reload frees the seat, and the reloaded page takes one again by itself under the name it remembers —
  // the reload is an arrival, which is the one case that seats itself (`docs/design/room-is-the-join-screen.md`).
  await guest
    .locator(".phone-lobby .fui-room-players")
    .locator(RIDER_NAME)
    .filter({ hasText: "Guest" })
    .first()
    .waitFor(); // The reseated phone lands on the lobby screen (#134).
  assert.equal(
    await guest.locator(".room-join").isVisible(),
    false,
    "the remembered name seats it again with no card in the way",
  );
  console.log("Guest lobby reload confirmed");
  await host.reload();
  await host
    .locator(":is(.online-roster,.fui-room-players):visible")
    .locator(RIDER_NAME)
    .filter({ hasText: "Guest" })
    .first()
    .waitFor();
  await host
    .getByRole("button", { name: "Room settings", exact: true })
    .waitFor({ state: "visible" });
  console.log("Creator lobby reload confirmed");
}

export async function checkRecovery(room: Room) {
  await reloadGuest(room);
  await reloadCreator(room.host);
  await resetRoom(room);
  await checkLobbyReloads(room);
}
