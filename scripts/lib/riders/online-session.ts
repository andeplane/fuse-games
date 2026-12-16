import type { Browser, Page } from "playwright";
import { smokeTimeout } from "../../smoke-timeout.js";
export const PAGE_TIMEOUT_MS = 30_000;
export const ROUND_TIMEOUT_MS = 90_000;
export interface Room {
  readonly browser: Browser;
  readonly host: Page;
  readonly guest: Page;
  readonly riders: Page[];
  readonly url: string;
  readonly roundReports: { round: number; length: number }[];
  readonly errors: string[];
}
export interface Snapshot {
  kind: "snapshot";
  at: number;
  matchId: string;
  round: number;
  tick: number;
  phase: string;
  playerId: string;
  players: Array<{ id: string; alive: boolean; angle: number }>;
}
export const latest = (page: Page) =>
  page.evaluate(() =>
    (Reflect.get(window, "__snapshots") as Snapshot[] | undefined)?.at(-1),
  );
export const recording = (page: Page) =>
  page.addInitScript(() => {
    const list: unknown[] = [];
    Reflect.set(window, "__snapshots", list);
    window.addEventListener("fuse-benchmark", (event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.kind === "snapshot") {
        list.push(detail);
        if (list.length > 400) list.shift();
      }
    });
  });
export const waitPhase = (
  page: Page,
  phases: string[],
  timeout = PAGE_TIMEOUT_MS,
) =>
  page.waitForFunction(
    (wanted) => {
      const list = Reflect.get(window, "__snapshots") as Snapshot[] | undefined;
      const state = list?.at(-1);
      return !!state && wanted.includes(state.phase);
    },
    phases,
    { timeout: smokeTimeout(timeout) },
  );
export const waitRound = (
  page: Page,
  round: number,
  timeout = ROUND_TIMEOUT_MS,
) =>
  page.waitForFunction(
    (wanted) => {
      const list = Reflect.get(window, "__snapshots") as Snapshot[] | undefined;
      const state = list?.at(-1);
      return !!state && state.round >= wanted;
    },
    round,
    { timeout: smokeTimeout(timeout) },
  );
// A member's own name: these lists also carry the HOST badge and the status lines, and `getByText` is not case
// sensitive, so "Host" would match the badge too. The watching list is nested in `.fui-room-players`, so this matches a
// watcher's name as well as a rider's — no spectator takes part in this smoke.
export const RIDER_NAME = ":is(.room-rider strong, .online-score-name)";
// WebKit reports a send on a channel whose transport just died as a page error (the transport gates on connection state, but the last task hop can still race),
// and a spurious same-origin access-control failure from Phaser's asset loader that Chromium never raises.
const benign = (error: Error) =>
  /Error sending (binary data|string) through RTCDataChannel|due to access control checks/.test(
    error.message,
  );
export const watch = (errors: string[], page: Page, label: string) =>
  page.on("pageerror", (error) => {
    if (benign(error)) return;
    errors.push(`${label}: ${error.message}`);
    console.error(`${label.toUpperCase()} ERROR`, error);
  });

// The first match may have ended by now: the results dialog opens on its own and must be closed before the room actions.
export const closeRecap = async (page: Page) => {
  if (await page.locator("dialog[open]").count())
    await page.getByRole("button", { name: "Back", exact: true }).click();
};
