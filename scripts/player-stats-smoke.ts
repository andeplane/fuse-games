/** Real history HTTP + UI with an injected identity provider. No real Google account or production data. */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { createServer } from "vite";
import { chromium, webkit, type Page, type Browser } from "playwright";
import { WebSocket } from "ws";
import { createDevRoomService } from "../service/dev.js";
import { authFrame, peerId } from "fuse-network-be";
import {
  beginMatchParticipant,
  finalizeMatchStatsRound,
  recordDeath,
  snapshotMatchStats,
  type MatchStatsState,
} from "../games/fuse-riders/src/engine/match-stats.js";
import { rankRound } from "../games/fuse-riders/src/engine/leaderboard.js";
import type { MatchResult } from "../games/fuse-riders/src/platform.js";

import {
  checkHistory,
  checkMatchFeed,
  checkLeaderboard,
  updateAccount,
  type Run,
} from "./lib/player-history.js";

const vite = await createServer({
  server: { host: "127.0.0.1", port: 0 },
  logLevel: "error",
});
await vite.listen();
const origin = `http://127.0.0.1:${(vite.httpServer!.address() as AddressInfo).port}`;
let now = Date.now();
const service = createDevRoomService({
  now: () => now,
  allowedOrigins: [origin],
  identity: async (token) =>
    token.startsWith("smoke:") ? token.slice(6) : undefined,
});
await new Promise<void>((resolve) =>
  service.server.listen(0, "127.0.0.1", resolve),
);
const api = `http://127.0.0.1:${(service.server.address() as AddressInfo).port}`;
const sockets: WebSocket[] = [];
const call = (path: string, init: RequestInit = {}) =>
  fetch(api + path, { ...init, headers: { Origin: api, ...init.headers } });
// Two wins and a draw over three rounds. Use the same point scale and
// tie rules as the game for every seat, including the practice bot.
function scoreMatch(
  stats: MatchStatsState,
  participants: string[],
  victor: string,
) {
  const racers = participants.map((id) => ({ id, name: stats.get(id)!.name }));
  const draw = rankRound(racers);
  const won = rankRound(
    racers.map((rider, i) =>
      rider.id === victor
        ? rider
        : { ...rider, eliminatedAtTick: racers.length - i },
    ),
  );
  finalizeMatchStatsRound(stats, participants, victor, won);
  const roundPlayers = snapshotMatchStats(stats);
  finalizeMatchStatsRound(stats, participants, victor, won);
  finalizeMatchStatsRound(stats, participants, undefined, draw);
  return roundPlayers;
}

function matchStats(ids: string[], participants: string[], match: number) {
  const stats: MatchStatsState = new Map();
  participants.forEach((id, slot) =>
    beginMatchParticipant(stats, {
      id,
      slot,
      name: ["Neon Rider", "Alex", "Sam", "CPU"][
        id === "bot:1" ? 3 : ids.indexOf(id)
      ]!,
      color: ["#22d3ee", "#ff4fa3", "#a3e635", "#fb923c"][slot]!,
    }),
  );
  if (participants.includes(ids[0]!) && participants.includes(ids[1]!)) {
    recordDeath(stats, ids[1]!, "explosion", ids[0], "shell");
    recordDeath(stats, ids[0]!, "trail", ids[1]);
  }
  if (participants.includes("bot:1"))
    recordDeath(stats, "bot:1", "explosion", ids[0], "bomb");
  const winner = participants[participants.length === 2 ? 0 : match % 3]!;
  const roundPlayers = scoreMatch(stats, participants, winner);
  const players = snapshotMatchStats(stats).map((p) => ({
    ...p,
    survivalTicks: 1700,
    longestSurvivalTicks: 820,
    distanceUnits: 9875.25,
    bombsPlaced: 12,
    pickupsCollected: 8,
  }));
  const result: MatchResult = {
    matchId: `smoke-${match}`,
    length: 3,
    finishers: participants.filter((id) => !id.startsWith("bot:")).sort(),
    players,
  };
  return { players, result, roundPlayers };
}

const practiceMatch = 7;
const otherRidersMatch = practiceMatch + 1;
function participantsFor(ids: string[], match: number) {
  if (match === otherRidersMatch) return ids.slice(1);
  if (match === practiceMatch) return [ids[0]!, "bot:1"];
  return match % 2 ? ids : [...ids, "bot:1"];
}
async function recordMatch(
  created: { code: string },
  tokens: string[],
  ids: string[],
  match: number,
) {
  now += 1000;
  const participants = participantsFor(ids, match);
  const { players, result, roundPlayers } = matchStats(
    ids,
    participants,
    match,
  );
  for (let i = 0; i < tokens.length; i++) {
    if (!participants.includes(ids[i]!)) continue;
    const headers = {
      Authorization: `Bearer ${tokens[i]}`,
      "X-Fuse-Identity": `smoke:user${i}`,
      "Content-Type": "application/json",
    };
    const response = await call(`/api/rooms/${created.code}/results`, {
      method: "POST",
      headers,
      body: JSON.stringify({ result }),
    });
    assert.equal(response.status, 200, await response.text());
    for (const round of match === 0 ? [1, 2] : [1]) {
      const roundResponse = await call(
        `/api/rooms/${created.code}/round-results`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            result: {
              ...result,
              round,
              roundDuration: {
                version: 1,
                ticks: players[0]!.longestSurvivalTicks,
              },
              length: 1,
              players: roundPlayers.map((player) => ({
                ...player,
                survivalTicks: players[0]!.longestSurvivalTicks,
                longestSurvivalTicks: players[0]!.longestSurvivalTicks,
              })),
            },
          }),
        },
      );
      assert.equal(roundResponse.status, 200, await roundResponse.text());
    }
  }
}
async function recordHistory() {
  const created = (await (
    await call("/api/rooms", { method: "POST" })
  ).json()) as { code: string; token: string };
  const tokens = [created.token, "a".repeat(64), "b".repeat(64)];
  for (const token of tokens)
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(
        `${api.replace("http", "ws")}/api/rooms/${created.code}/ws`,
        { origin: api },
      );
      sockets.push(socket);
      // The token is the socket's first frame and never part of its URL (docs/online/TOKEN-TRANSPORT.md).
      socket.once("open", () => socket.send(authFrame(token)));
      socket.once("message", () => resolve());
      socket.once("error", reject);
    });
  const ids = tokens.map(peerId);
  // Seven games with opponents include eight qualifying rounds.
  for (let match = 0; match < practiceMatch; match++)
    await recordMatch(created, tokens, ids, match);
  const rated = await currentProfile();
  assert.equal(rated.profile.rating.games, 8);
  // Practice belongs only to personal history. A match between the two other players
  // completes the eight-game public feed without adding to our account.
  await recordMatch(created, tokens, ids, practiceMatch);
  await recordMatch(created, tokens, ids, otherRidersMatch);
  const initial = await currentProfile();
  assert.deepEqual(
    initial.profile.rating,
    rated.profile.rating,
    "practice leaves Elo and its chart unchanged",
  );
  assert.equal(
    initial.profile.rating.games,
    8,
    "only rounds with human opponents count",
  );
  return initial;
}
async function currentProfile() {
  const initial = (await (
    await call("/api/me", { headers: { Authorization: "Bearer smoke:user0" } })
  ).json()) as {
    profile: { rank: number; rating: { value: number; games: number } };
  };
  return initial;
}
async function mountAccount(page: Page) {
  // tsx keepNames helper for functions serialized into page.evaluate; no game API is patched.
  await page.addInitScript("window.__name = value => value");
  await page.goto(new URL("fuse-riders/?mute", origin).href);
  await page.locator(".online-app .landing-top.fui-top-bar").waitFor();
  await page.evaluate(
    async ({ api }) => {
      const path = "/games/fuse-riders/src/online/account-panel.ts";
      const { createAccountPanel } = (await import(
        path
      )) as typeof import("../games/fuse-riders/src/online/account-panel.js");
      let listener:
        ((account: { name: string } | undefined) => void) | undefined;
      const panel = createAccountPanel({
        profileUrl: `${api}/api/me`,
        leaderboardUrl: `${api}/api/leaderboard`,
        historyUrl: (before) =>
          `${api}/api/me/matches${before === undefined ? "" : `?before=${before}`}`,
        matchesUrl: (before) =>
          `${api}/api/matches${before === undefined ? "" : `?before=${before}`}`,
        localName: () => "Neon Rider",
        fetch: (input, init) => fetch(input, init),
        track: () => {},
        auth: {
          watch: (cb) => {
            listener = cb;
            cb({ name: "Neon Rider" });
            return () => {};
          },
          token: async () => "smoke:user0",
          ready: async () => {},
          warm: () => {},
          signIn: async () => {
            listener?.({ name: "Neon Rider" });
          },
          signOut: async () => {
            listener?.(undefined);
          },
          remember: () => {},
        },
      });
      const app = document.querySelector(".online-app")!;
      const landing = app.querySelector(".landing-top-end")!;
      for (const control of landing.querySelectorAll(".landing-account"))
        control.remove();
      for (const dialog of app.querySelectorAll(".stats-dialog"))
        dialog.remove();
      landing.append(
        panel.matchesButton,
        panel.leaderboardButton,
        panel.button,
      );
      app.append(panel.dialog);

      // The bar mirrors its account source. Bind it to this fixture's panel
      // just as landing.ts does when it installs the production account.
      const barPath = "/packages/fuse-ui/src/top-bar.ts";
      const { createTopBar } = (await import(
        barPath
      )) as typeof import("../packages/fuse-ui/src/top-bar.js");
      createTopBar({
        element: app.querySelector<HTMLElement>(".landing-top")!,
        account: panel.button,
      });
    },
    { api },
  );
}

async function checkPlayer(browser: Browser, run: Omit<Run, "page">) {
  const { name, viewport } = run;
  const page = await browser.newPage({ viewport });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mountAccount(page);
  const session = { page, ...run };
  await checkHistory(session, call);
  await checkMatchFeed(session, api);
  await checkLeaderboard(session);
  await updateAccount(session);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`PASS stats + matches + leaderboard ${name} ${viewport.width}px`);
}
try {
  const initial = await recordHistory();
  await mkdir("artifacts", { recursive: true });
  for (const [name, launcher] of [
    ["chromium", chromium],
    ["webkit", webkit],
  ] as const) {
    const browser = await launcher.launch({ headless: true });
    try {
      for (const viewport of [
        { width: 1280, height: 1000 },
        { width: 390, height: 844 },
      ]) {
        await checkPlayer(browser, { name, viewport, initial });
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  for (const socket of sockets) socket.terminate();
  await service.close();
  await vite.close();
}
