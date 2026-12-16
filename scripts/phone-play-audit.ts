/**
 * Screenshots real play at 390×844 and 844×390. Each phone case fails if its
 * field does not cover the viewport edge to edge, the page scrolls, a visible
 * primary control is clipped, or the game or capture raises an error.
 * The report also identifies touch targets below 44 × 44 CSS pixels.
 *
 *   pnpm build && pnpm exec tsx scripts/phone-play-audit.ts
 *   pnpm exec tsx scripts/phone-play-audit.ts fuseball ball-bros
 *   AUDIT_DESKTOP=1 pnpm exec tsx scripts/phone-play-audit.ts  # also record desktop
 *   AUDIT_OUT=artifacts/before pnpm exec tsx scripts/phone-play-audit.ts
 *   AUDIT_URL=http://localhost:8787/ pnpm exec tsx scripts/phone-play-audit.ts
 *
 * Desktop observations are informational. Chromium touch emulation does not
 * exercise real browser bars or operating-system gesture regions.
 */
import type { Browser, Page } from "playwright";
import {
  measurePlay,
  observePlay,
  type Expectations,
} from "./lib/phone-play-geometry.js";
import type { Recipe } from "./lib/play-recipes.js";
import { mkdir, writeFile } from "node:fs/promises";
import { gamePagePath } from "../packages/fuse-ui/src/game-path.js";
import { launchSelected } from "./lib/browser.js";
import {
  PHONE_PLAY_GAME_IDS,
  PHONE_PLAY_RECIPES,
  PHONE_PLAY_SURFACES,
} from "./lib/phone-play-cases.js";
import { startRoomService } from "./lib/server.js";

const VIEWPORTS = {
  portrait: { width: 390, height: 844 },
  landscape: { width: 844, height: 390 },
  ...(process.env.AUDIT_DESKTOP
    ? { desktop: { width: 1440, height: 900 } }
    : {}),
} as const;

const TIMEOUT_MS = 20_000;
const OBSERVATION_TIMEOUT_MS = 3000;
const ERROR_LINES = 7;
const NOTICE = "Dismiss controls";

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CaseResult {
  reachedPlay: boolean;
  field?: Bounds;
  board?: Bounds;
  cover?: number;
  fit?: number;
  scrolls?: boolean;
  controlsObserved?: number;
  clippedControls?: string[];
  smallTouchTargets?: string[];
  failures: string[];
}

function detail(error: unknown): string {
  return String(error).split("\n").slice(0, ERROR_LINES).join("\n");
}

const wanted = process.argv.slice(2);
const unknown = wanted.filter((id) => !PHONE_PLAY_GAME_IDS.includes(id));
if (unknown.length > 0)
  throw new Error(`Unknown browser game: ${unknown.join(", ")}`);

const ids = wanted.length > 0 ? wanted : PHONE_PLAY_GAME_IDS;
const out = process.env.AUDIT_OUT ?? "artifacts/phone-play-audit";
await mkdir(out, { recursive: true });
const server = process.env.AUDIT_URL ? undefined : await startRoomService();
const root = (process.env.AUDIT_URL ?? server?.url ?? "").replace(/\/?$/, "/");
const report: Record<string, Record<string, CaseResult>> = {};

type Surface = (typeof PHONE_PLAY_SURFACES)[string];
type PlayCase = {
  id: string;
  name: string;
  viewport: Expectations["viewport"];
  phone: boolean;
};

function record(
  result: CaseResult,
  measure: ReturnType<typeof measurePlay>,
  expected: Expectations,
) {
  const {
    fieldFits,
    boardFits,
    expectedViewport,
    missingControls,
    ...observations
  } = measure;
  Object.assign(result, observations);
  result.reachedPlay = true;
  if (!expectedViewport)
    result.failures.push("Page did not use the requested CSS viewport");
  if (!fieldFits)
    result.failures.push(
      "Playfield does not meet every viewport edge within 1 CSS pixel",
    );
  if (!boardFits)
    result.failures.push("Interactive board is missing or clipped");
  if (result.scrolls) result.failures.push("Gameplay document scrolls");
  if (expected.phone && missingControls.length > 0)
    result.failures.push(
      `Missing visible primary controls: ${missingControls.join("; ")}`,
    );
  if (measure.clippedControls.length > 0)
    result.failures.push(
      `Clipped controls: ${measure.clippedControls.join(", ")}`,
    );
}

async function enterPlay(
  page: Page,
  id: string,
  surface: Surface,
  recipe: Recipe,
) {
  const response = await page.goto(
    new URL(`${gamePagePath(id)}?mute`, root).href,
  );
  if (!response?.ok())
    throw new Error(
      `Game page returned ${response?.status() ?? "no response"}`,
    );
  await recipe(page);
  const field = page.locator(surface.field).filter({ visible: true }).first();
  await field.waitFor();
  const guide = page.getByRole("button", {
    name: NOTICE,
    exact: true,
  });
  if (await guide.isVisible()) await guide.click();

  return field;
}

async function inspect(
  page: Page,
  run: PlayCase,
  surface: Surface,
  recipe: Recipe,
  result: CaseResult,
) {
  page.setDefaultTimeout(TIMEOUT_MS);
  page.on("pageerror", (error) => {
    result.failures.push(`Page error: ${error.message}`);
  });
  try {
    const field = await enterPlay(page, run.id, surface, recipe);
    const expected = {
      boardSelector: surface.board,
      groups:
        typeof surface.controls === "string"
          ? [surface.controls]
          : surface.controls,
      viewport: run.viewport,
      phone: run.phone,
    };
    const geometry = await field.evaluate(observePlay, {
      groups: expected.groups,
      boardSelector: expected.boardSelector,
      timeoutMs: OBSERVATION_TIMEOUT_MS,
    });
    record(result, measurePlay(geometry, expected), expected);
  } catch (error) {
    result.failures.push(detail(error));
  }
  await page
    .screenshot({ path: `${out}/${run.id}-${run.name}.png` })
    .catch((error: unknown) => {
      result.failures.push(`Screenshot failed: ${detail(error)}`);
    });
}

async function audit(browser: Browser, run: PlayCase, result: CaseResult) {
  const surface = PHONE_PLAY_SURFACES[run.id];
  const recipe = PHONE_PLAY_RECIPES[run.id];
  if (!surface || !recipe) {
    result.failures.push("Missing gameplay recipe or field selector");
    return;
  }
  const context = await browser.newContext({
    viewport: run.viewport,
    hasTouch: run.phone,
    isMobile: run.phone,
    deviceScaleFactor: 2,
  });
  try {
    await inspect(await context.newPage(), run, surface, recipe, result);
  } finally {
    await context.close();
  }
}

async function auditGames(browser: Browser) {
  let phoneFailures = 0;
  for (const id of ids) {
    report[id] = {};
    for (const [name, viewport] of Object.entries(VIEWPORTS)) {
      const phone = name !== "desktop";
      const result: CaseResult = { reachedPlay: false, failures: [] };
      report[id][name] = result;
      await audit(browser, { id, name, viewport, phone }, result);
      if (phone && result.failures.length > 0) phoneFailures++;
      console.log(`${id} ${name} ${JSON.stringify(result)}`);
    }
  }
  return phoneFailures;
}

let phoneFailures = 0;
try {
  const browser = await launchSelected("chromium");
  try {
    phoneFailures = await auditGames(browser);
  } finally {
    await browser.close();
  }
} finally {
  await server?.stop();
  await writeFile(`${out}/report.json`, `${JSON.stringify(report, null, 2)}\n`);
}
if (phoneFailures) {
  console.error(
    `${phoneFailures} phone gameplay case(s) failed. See ${out}/report.json`,
  );
  process.exitCode = 1;
}
