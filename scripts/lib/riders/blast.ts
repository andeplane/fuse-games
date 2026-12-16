import { mountWorldArena, readArenaPixels } from "../riders-render-fixture.js";
import { visualFixture } from "../benchmark-fixture.js";
import { themes } from "../../../games/fuse-riders/src/render/themes.js";

type Mode = "webgl" | "phaser-canvas";

async function prepare(mode: Mode) {
  const { arena, canvas } = await mountWorldArena(
    mode === "webgl" ? "auto" : "canvas",
  );
  const renderer = arena.metrics().renderer;
  if (mode === "webgl" && arena!.metrics().renderer !== "webgl")
    throw Error("WebGL did not start");
  const base = {
    ...visualFixture(100),
    players: [],
    bombs: [],
    blasts: [],
    pickups: [],
    portalPairs: [],
    gravityFields: [],
  };
  const blast = {
    bombId: 42,
    circle: { x: 800, y: 450, radius: 140 },
    expiresAtTick: 108,
  };
  const paint = (
    snapshot:
      | typeof base
      | (Omit<typeof base, "blasts"> & { blasts: (typeof blast)[] }),
    theme: keyof typeof themes,
  ) => {
    arena.render(snapshot, 1000, themes[theme], "blast-browser");
  };
  const read = () => readArenaPixels(canvas, renderer);
  return { mode, arena, canvas, base, blast, paint, read };
}

type Fixture = Awaited<ReturnType<typeof prepare>>;

function checkPhases({ mode, base, blast, paint, read }: Fixture) {
  const results = [];
  for (const theme of ["neon-pixel", "clean-neon"] as const) {
    paint(base, theme);
    const baseline = read();
    const areas: number[] = [];
    for (const tick of [100, 102.4, 105.2, 107.5]) {
      paint({ ...base, tick, blasts: [blast] }, theme);
      const pixels = read();
      let bright = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (
          pixels[i]! > 160 &&
          pixels[i + 1]! > 70 &&
          pixels[i + 2]! < 180 &&
          pixels[i]! > baseline[i]! + 50
        )
          bright++;
      }
      areas.push(bright);
    }
    // Repeated snapshots and expired blasts must not restart or retain a flash.
    paint({ ...base, tick: 102.4, blasts: [blast] }, theme);
    const first = read();
    paint({ ...base, tick: 102.4, blasts: [blast] }, theme);
    const repeat = read();
    if (!first.every((value, i) => value === repeat[i]))
      throw Error(`${mode}: repeated blast changed`);
    paint({ ...base, tick: 108, blasts: [blast] }, theme);
    const expired = read();
    if (!baseline.every((value, i) => value === expired[i]))
      throw Error(`${mode}: expired blast remained visible`);
    results.push({ theme, brightPixels: areas });
  }
  return results;
}

function drawContactSheet({ base, blast, paint }: Fixture) {
  // Top: one explosion at 25/125/225/325 ms. Bottom: five bombs at the same age.
  paint(
    {
      ...base,
      tick: 100.5,
      blasts: [
        ...[108, 106, 104, 102].map((expiresAtTick, i) => ({
          ...blast,
          circle: { x: 200 + i * 400, y: 270, radius: 150 },
          expiresAtTick,
        })),
        ...[42, 43, 44, 45, 46].map((bombId, i) => ({
          bombId,
          circle: { x: 160 + i * 320, y: 650, radius: 130 },
          expiresAtTick: 106,
        })),
      ],
    },
    "neon-pixel",
  );
  const captions = document.createElement("div");
  captions.style.cssText =
    "position:fixed;inset:0;pointer-events:none;color:#a5bfff;font:16px monospace;letter-spacing:2px";
  for (const [text, top] of [
    ["POP / BLOOM / BREAK / CLEAR", 65],
    ["FIVE SIMULTANEOUS BOMBS · DIFFERENT IDS, SAME AGE", 475],
  ] as const) {
    const label = document.createElement("div");
    label.textContent = text;
    label.style.cssText = `position:absolute;top:${top}px;left:60px`;
    captions.append(label);
  }
  document.body.append(captions);
}

export async function checkBlast(mode: Mode) {
  const fixture = await prepare(mode);
  const { arena, canvas } = fixture;
  const results = checkPhases(fixture);
  drawContactSheet(fixture);
  Reflect.set(window, "disposeBlastCheck", () => {
    arena.destroy();
    canvas.remove();
  });
  return { mode, results };
}
