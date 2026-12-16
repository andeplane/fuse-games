import type { Page } from "playwright";
import assert from "node:assert/strict";

export async function waitForPlayControls(
  page: Page,
  turn: string | null = null,
): Promise<void> {
  await page.bringToFront();
  await page.waitForFunction(
    (previous) => {
      const room = document.querySelector<HTMLElement>(".birds-room");
      if (!room) return false;
      // A normal deadline can move the turn while admission/rendering catches up. Reacquire it before acting.
      if (
        previous !== null &&
        (room.dataset.turn !== previous || room.dataset.phase !== "aiming")
      )
        return true;
      const pass = [...room.querySelectorAll<HTMLButtonElement>("button")].find(
        (button) => button.textContent === "PASS",
      );
      return (
        !document.hidden &&
        room.dataset.phase === "aiming" &&
        document.querySelector<HTMLElement>("canvas[data-ready]")?.dataset
          .ready === "true" &&
        !!pass &&
        !pass.disabled
      );
    },
    turn,
    { timeout: 30_000 },
  );
}
function observePlayers(first: Page, second: Page) {
  return Promise.all(
    [first, second].map((page) =>
      page.evaluate(() => {
        const room = document.querySelector<HTMLElement>(".birds-room");
        const label = document.querySelector(".birds-turn")?.textContent ?? "";
        const actor = room?.querySelector<HTMLElement>(".birds-player.current");
        const pass = [
          ...(room?.querySelectorAll<HTMLButtonElement>("button") ?? []),
        ].find((button) => button.textContent === "PASS");
        return {
          turn: room?.dataset.turn,
          phase: room?.dataset.phase,
          match: room?.dataset.match,
          round: room?.dataset.round,
          actor: actor?.dataset.playerId,
          ordinal: Number(actor?.dataset.appliedOrdinal),
          mine: label.includes("YOUR TURN"),
          seconds: Number(label.match(/(\d+)s/)?.[1] ?? 0),
          playable:
            !document.hidden &&
            document.querySelector<HTMLElement>("canvas[data-ready]")?.dataset
              .ready === "true" &&
            !!pass &&
            !pass.disabled,
        };
      }),
    ),
  );
}
type Snapshot = Awaited<ReturnType<typeof observePlayers>>[number];
function synchronized(
  snapshots: Snapshot[],
): snapshots is [Snapshot, Snapshot] {
  const [a, b] = snapshots;
  return !(
    !a ||
    !b ||
    a.turn !== b.turn ||
    a.match !== b.match ||
    a.round !== b.round ||
    a.actor !== b.actor ||
    !a.actor ||
    !Number.isSafeInteger(a.ordinal) ||
    a.ordinal !== b.ordinal ||
    a.phase !== "aiming" ||
    b.phase !== "aiming" ||
    a.mine === b.mine
  );
}
async function configureCpu(first: Page, second: Page, tv: Page) {
  const cpuRate = Number(process.env.FUSE_BIRDS_CPU_RATE ?? 1);
  assert.ok(Number.isFinite(cpuRate) && cpuRate >= 1 && cpuRate <= 6);
  if (cpuRate > 1) {
    for (const page of [first, second, tv]) {
      const session = await page.context().newCDPSession(page);
      await session.send("Emulation.setCPUThrottlingRate", { rate: cpuRate });
    }
    console.log(`Pass-loop CPU slowdown: ${cpuRate}x on every page`);
  }
}
export async function finishTimedRound(
  first: Page,
  second: Page,
  tv: Page,
  output: string,
) {
  await configureCpu(first, second, tv);

  // Finish a real room without changing clocks or injecting game state. Sudden-death water bounds all-pass play.
  let recoveredPhonePasses = 0;
  for (let turns = 0; turns < 100; turns++) {
    await first.waitForFunction(() =>
      ["aiming", "over"].includes(
        document.querySelector<HTMLElement>(".birds-room")?.dataset.phase ?? "",
      ),
    );
    if (
      (await first.locator(".birds-room").getAttribute("data-phase")) === "over"
    )
      break;
    const snapshots = await observePlayers(first, second);

    if (!synchronized(snapshots)) {
      // Reacquire current state rather than waiting forever for a turn a peer has already passed.
      await first.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          ),
      );
      continue;
    }
    const [a, b] = snapshots;
    const oldTurn = a.turn!;
    const active = a.mine ? first : second;
    const receiver = active === first ? second : first;
    if (!(a.mine ? a.playable : b.playable)) {
      await waitForPlayControls(active, oldTurn);
      // Sample both replicas and their remaining deadlines again after readiness; do not click from a stale label.
      continue;
    }
    if (Math.min(a.seconds, b.seconds) < 12) {
      console.log(
        `Turn ${oldTurn} too close to deadline for a causal PASS check; waiting for the next turn`,
      );
      await first.waitForFunction(
        (previous) =>
          document.querySelector<HTMLElement>(".birds-room")?.dataset.turn !==
          previous,
        oldTurn,
      );
      continue;
    }
    console.log(
      `Passing turn ${oldTurn} on ${active === first ? "SKYE" : "EMBER"}`,
    );
    await active
      .locator(`.birds-room[data-turn="${oldTurn}"][data-phase="aiming"]`)
      .getByRole("button", { name: "PASS", exact: true })
      .click({ timeout: 3000 });
    // The engine increments a player's ordinal only when that player's scoped action is applied.
    // Observe the receiving replica's copied view; neither a queued packet nor a turn deadline can satisfy this.
    // Ordinal gaps are allowed, and this isolated flow submits only this PASS after the paired baseline.
    await receiver.waitForFunction(
      (expected) => {
        const room = document.querySelector<HTMLElement>(".birds-room");
        const actor = [
          ...(room?.querySelectorAll<HTMLElement>(".birds-player") ?? []),
        ].find((card) => card.dataset.playerId === expected.actor);
        return (
          !!room &&
          room.dataset.match === expected.match &&
          room.dataset.round === expected.round &&
          Number(actor?.dataset.appliedOrdinal) >= expected.ordinal
        );
      },
      {
        actor: a.actor,
        match: a.match,
        round: a.round,
        ordinal: a.ordinal + 1,
      },
      { timeout: 30_000 },
    );
    assert.ok(
      Number(
        await receiver
          .locator(`.birds-player[data-player-id="${a.actor}"]`)
          .getAttribute("data-applied-ordinal"),
      ) > a.ordinal,
      "the receiving replica applied the ordinary PASS; deadlines never increment the actor ordinal",
    );
    if (active === second) recoveredPhonePasses++;
    await Promise.all(
      [first, second].map((page) =>
        page.waitForFunction(
          (previous) => {
            const room = document.querySelector<HTMLElement>(".birds-room");
            return (
              room?.dataset.turn !== previous || room?.dataset.phase === "over"
            );
          },
          oldTurn,
          { timeout: 30_000 },
        ),
      ),
    );
  }
  assert.ok(
    recoveredPhonePasses > 0,
    "the automatically readmitted phone must apply a PASS; ordinary deadlines alone cannot prove recovery",
  );
  for (const p of [first, second, tv])
    await p.locator('.birds-room[data-phase="over"]').waitFor();
  await first.screenshot({ path: `${output}/result.png` });
  await first.locator(".fui-results:not([hidden])").waitFor();
  await first
    .locator('.fui-results-actions button[data-action="rematch"]')
    .click();
  for (const p of [first, second, tv]) {
    await p
      .locator('.birds-room[data-phase="aiming"]')
      .waitFor({ timeout: 60_000 });
    await p
      .getByRole("button", { name: "Scatter Bomb, 3 shots remaining" })
      .waitFor();
  }
}
