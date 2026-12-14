import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import {
  defaultPick,
  partyGame,
  validPick,
  type PartyConfig,
  type PartySnapshot,
} from "fuse-network-protocol";
import type { Page } from "playwright";
import { launchSelected, newSmokePage } from "./lib/browser.js";
import { smokeTimeout } from "./smoke-timeout.js";

// ONLINE_URL=http://localhost:8787/ pnpm exec tsx scripts/fuse-party-smoke.ts [--players 2|3|4|5] [--tv] [--launch game-id]
// Only playlist setup uses an API command. Players join, ready up, start and
// advance through the UI. The games must play out and submit their own results.
const {
  values: { tv: shared, launch, players },
} = parseArgs({
  options: {
    tv: { type: "boolean", default: false },
    launch: { type: "string" },
    players: { type: "string", default: "2" },
  },
});
assert.match(players, /^[2-5]$/, "--players must be 2, 3, 4 or 5");
const playerCount = Number(players);
const names = ["Ada", "Bo", "Cy", "Dee", "Eli"].slice(0, playerCount);
const first = launch ?? "fuse-freight";
assert.ok(
  partyGame(first)?.counts.includes(playerCount),
  `Expected a Cup game id supporting ${playerCount} players`,
);
const second = first === "fuse-surge" ? "fuse-freight" : "fuse-surge";
const config: PartyConfig = {
  shared,
  homePicks: false,
  trailingPicks: false,
  picks: [first, second].map((gameId) => {
    const pick = defaultPick(gameId, playerCount);
    const short = {
      ...pick,
      // Different game lengths must still award one placement apiece.
      rounds: !launch && gameId === "fuse-surge" ? 2 : 1,
      preset: gameId === "fuse-freight" ? "short" : pick.preset,
    };
    // Four-player doubles require a full three-match rotation even for launch checks.
    return validPick(short, playerCount) ? short : pick;
  }),
};
const base = new URL(
  "party/",
  process.env.ONLINE_URL ?? "http://localhost:8787/",
);
const failures: string[] = [];
const browser = await launchSelected("chromium");

async function open(role: string, phone = false) {
  const page = await newSmokePage(
    browser,
    phone
      ? {
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
        }
      : { viewport: { width: 1440, height: 900 } },
    35_000,
  );
  page.on("pageerror", (error) => failures.push(`${role}: ${error.message}`));
  return page;
}

async function enter(page: Page, name: string, code?: string) {
  await page.goto(
    new URL(code ? `?room=${code}&mute` : "?host=1&mute", base).href,
  );
  if (code)
    assert.equal(await page.locator("[data-party-code]").inputValue(), code);
  await page.locator("[data-party-name]").fill(name);
  await page.locator("[data-party-submit]").click();
  await page.locator(".party-lobby").waitFor();
}

async function configure(host: Page, endpoint: string, code: string) {
  // Keep member credentials in the page. A fresh sync avoids sending a stale
  // edit after the guest or TV has joined.
  await host.evaluate(
    async ({ endpoint, code, config }) => {
      const token = localStorage.getItem(`fuse.party.player.${code}`);
      if (!token) throw new Error("Host did not retain its party membership");
      const headers = { "Content-Type": "application/json" };
      const sync = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          token,
          code,
          command: { type: "sync", revision: -1 },
        }),
      });
      if (!sync.ok) throw new Error(`Party sync failed (${sync.status})`);
      const { revision } = (await sync.json()) as PartySnapshot;
      const response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          token,
          code,
          command: { type: "config", config, revision },
        }),
      });
      if (!response.ok)
        throw new Error(`Party setup failed (${response.status})`);
    },
    { endpoint, code, config },
  );
}

async function running(page: Page, gameId: string) {
  const controller = shared && !new URL(page.url()).searchParams.has("display");
  // Inspect the live frame in one render. An unattended Surge round can
  // finish before several separate browser round trips have completed.
  const observed = await page.waitForFunction(
    ({ gameId, controller }) => {
      const frame = document.querySelector<HTMLIFrameElement>(
        `body[data-playing="true"] iframe[data-party-game="${gameId}"]`,
      );
      const child = frame?.contentDocument;
      if (!frame || !child || frame.inert) return;
      if (gameId === "fuse-freight" || gameId === "fuse-surge") {
        const prefix = gameId === "fuse-freight" ? "ff" : "fs";
        const live = child.querySelector(
          `.${prefix}-room[data-stage="running"]`,
        );
        const screen = child.querySelector(
          `.${prefix}-${controller ? "controller" : "stage"}`,
        );
        if (!live || !screen?.getClientRects().length) return;
        if (child.querySelector(".fui-invite")?.getClientRects().length)
          throw new Error("A native invitation is visible during the Cup");
      }
      return frame.src;
    },
    { gameId, controller },
  );
  const url = await observed.jsonValue();
  assert.ok(url);
  const src = new URL(url);
  assert.equal(src.origin, base.origin);
  assert.equal(src.searchParams.get("party"), "1");
  assert.ok(src.searchParams.has("mute"), "Mute must carry across games");
  assert.ok(!src.searchParams.has("token"), "No credential in the game URL");
}

async function checkLobby(page: Page, code: string) {
  await page
    .locator(".party-lobby .party-lineup-heading h2", { hasText: /^2 games$/i })
    .waitFor();
  assert.equal(new URL(page.url()).searchParams.get("room"), code);
  for (const { gameId } of config.picks)
    await page.locator(`.party-tile[data-game="${gameId}"]`).waitFor();
  const roster = page.locator(
    ".party-lobby .fui-slot-occupant .fui-roster-name",
  );
  await roster.nth(playerCount - 1).waitFor();
  assert.deepEqual(
    (await roster.allTextContents()).map((name) =>
      name.replace(/ \(you\)$/, ""),
    ),
    names,
  );
}

/** Observe what each client actually received from its own request. */
async function settled(
  page: Page,
  endpoint: string,
  phase: PartySnapshot["phase"],
) {
  const response = await page.waitForResponse(
    async (reply) => {
      if (
        reply.url() !== endpoint ||
        !reply.ok() ||
        reply.request().method() !== "POST"
      )
        return false;
      const snapshot = (await reply.json().catch(() => undefined)) as
        PartySnapshot | undefined;
      return snapshot?.phase === phase;
    },
    { timeout: smokeTimeout(130_000) },
  );
  const { results, scores, players } = (await response.json()) as PartySnapshot;
  assert.deepEqual(
    players.map(({ name }) => name),
    names,
  );
  const table = page.getByRole("table", {
    name: phase === "finished" ? "Final Cup standings" : "Cup standings",
    exact: true,
  });
  await table.waitFor();
  assert.equal(await table.locator("tbody tr").count(), playerCount);
  for (const { id, name } of players) {
    const row = table.locator("tbody tr", { hasText: name });
    assert.equal(
      await row.locator("td").last().textContent(),
      String(scores.find((score) => score.id === id)?.points),
    );
  }
  return { results, scores, ids: players.map(({ id }) => id) };
}

async function usePad(guest: Page, id: string, control: string) {
  const target = await guest.waitForFunction(
    ({ id, control }) => {
      const frame = document.querySelector<HTMLIFrameElement>(
        `body[data-playing="true"] iframe[data-party-game="${id}"]`,
      );
      const game = frame?.contentDocument;
      if (
        !frame ||
        !game ||
        frame.inert ||
        !game.querySelector('[data-phase="play"]')
      )
        return;
      for (const pad of game.querySelectorAll(control)) {
        const box = pad.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        if (!pad.contains(game.elementFromPoint(x, y))) continue;
        const origin = frame.getBoundingClientRect();
        pad.addEventListener(
          "pointerdown",
          (event) => {
            if (event.isTrusted) document.body.dataset.padHit = id;
          },
          { once: true },
        );
        return { x: x + origin.left, y: y + origin.top };
      }
    },
    { id, control },
  );
  const point = await target.jsonValue();
  assert.ok(point);
  const { x, y } = point;
  await guest.touchscreen.tap(x, y);
  await guest.waitForFunction((id) => document.body.dataset.padHit === id, id);
  console.log("Tapped " + id);
}

async function checkScores(pages: Page[], endpoint: string, games: string[]) {
  const phase = games.length === 1 ? "results" : "finished";
  const [host, ...others] = await Promise.all(
    pages.map((page) => settled(page, endpoint, phase)),
  );
  assert.ok(host);
  for (const other of others)
    assert.deepEqual(other, host, "Clients disagree on Cup results");
  assert.equal(new Set(host.ids).size, playerCount);
  assert.deepEqual(
    host.results.map(({ gameId, rounds }) => [gameId, rounds]),
    games.map((id) => [
      id,
      config.picks.find((pick) => pick.gameId === id)!.rounds,
    ]),
  );
  const ids = [...host.ids].sort();
  assert.deepEqual(host.scores.map((s) => s.id).sort(), ids);
  for (const { standings, rounds } of host.results) {
    assert.deepEqual(standings.map((s) => s.id).sort(), ids);
    assert.equal(
      standings.reduce((sum, row) => sum + row.points, 0),
      playerCount * (playerCount - 1) * rounds,
      "Every round counts towards the game standings",
    );
    for (const row of standings)
      assert.equal(
        row.place,
        1 + standings.filter((s) => s.points > row.points).length,
      );
  }
  for (const score of host.scores) {
    const expected: number = host.results.reduce((sum, { standings }) => {
      const row = standings.find((s) => s.id === score.id);
      assert.ok(row);
      const beaten = standings.filter((s) => s.place > row.place).length;
      const tied = standings.filter(
        (s) => s.place === row.place && s.id !== score.id,
      ).length;
      const points = 2 * beaten + tied;
      return sum + points;
    }, 0);
    assert.equal(score.points, expected, "Each game must count once");
    assert.equal(
      score.place,
      1 + host.scores.filter((s) => s.points > score.points).length,
    );
  }
  assert.equal(
    host.scores.reduce((sum, row) => sum + row.points, 0),
    playerCount * (playerCount - 1) * games.length,
  );
  console.log(`Confirmed ${games.join(" → ")} on ${pages.length} devices`);
}

try {
  const host = await open("host", shared);
  const [created] = await Promise.all([
    host.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/party" &&
        response.request().method() === "POST" &&
        response.ok(),
    ),
    enter(host, names[0]!),
  ]);
  const endpoint = created.url();
  const code = new URL(host.url()).searchParams.get("room");
  assert.ok(code && /^[A-Z0-9]{6}$/.test(code));
  const guests: Page[] = [];
  for (const name of names.slice(1)) {
    const player = await open(name, true);
    await enter(player, name, code);
    guests.push(player);
  }
  const guest = guests[0]!;
  const pages = [host, ...guests];
  if (shared) {
    const tv = await open("TV");
    await tv.goto(new URL(`?room=${code}&display=1&mute`, base).href);
    await tv.locator(".party-lobby").waitFor();
    pages.push(tv);
  }
  await configure(host, endpoint, code);
  await Promise.all(pages.map((page) => checkLobby(page, code)));
  for (const player of guests)
    await player.getByRole("button", { name: /^Ready$/i }).click();
  await host.getByRole("button", { name: /^Start Cup$/i }).click();
  await Promise.all([
    ...pages.map((page) => running(page, first)),
    ...(!launch ? [usePad(guest, first, ".ff-pad-left")] : []),
  ]);
  console.log(`Started ${first} on ${pages.length} devices`);
  if (!launch) {
    await checkScores(pages, endpoint, [first]);
    await host.locator("[data-party-next]").click();
    // Watch for the live input window before slower displays finish their checks.
    await Promise.all([
      ...pages.map((page) => running(page, second)),
      checkScores(pages, endpoint, [first, second]),
      usePad(guest, second, ".fs-jump"),
    ]);
    await host.locator("[data-party-rematch]").click();
    await Promise.all(pages.map((page) => checkLobby(page, code)));
    for (const player of guests)
      await player.getByRole("button", { name: /^Ready$/i }).waitFor();
    console.log(
      `Returned to the same lobby with ${playerCount} players and the two-game playlist`,
    );
    // Lose persistent browser storage. The tab can still reclaim the same seat.
    const key = `fuse.party.player.${code}`;
    await guest.evaluate((key) => localStorage.removeItem(key), key);
    await guest.reload();
    await checkLobby(guest, code);
    await guest
      .locator(".party-lobby")
      .getByRole("button", { name: /^Back$/i })
      .click();
    await guest.waitForURL(new URL("../?mute", base).href);
    assert.ok(
      await guest.evaluate(
        (key) => !localStorage.getItem(key) && !sessionStorage.getItem(key),
        key,
      ),
    );
    console.log("Recovered the guest seat on reload and cleared it on leave");
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
