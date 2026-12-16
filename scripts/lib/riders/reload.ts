import {
  mountWorldArena,
  readArenaPixels,
  pixelOffset,
} from "../riders-render-fixture.js";
import { visualFixture } from "../benchmark-fixture.js";
import { themes } from "../../../games/fuse-riders/src/render/themes.js";
import { BOMB_COOLDOWN_TICKS } from "../../../games/fuse-riders/src/engine/game.js";
import { RELOAD_RING_RADIUS } from "../../../games/fuse-riders/src/render/reload-ring.js";
type Mode = "webgl" | "phaser-canvas";

type Snapshot =
  import("../../../games/fuse-riders/src/engine/view.js").WorldView;

async function prepare(mode: Mode) {
  const { arena, canvas } = await mountWorldArena(
    mode === "webgl" ? "auto" : "canvas",
  );
  const renderer = arena.metrics().renderer;
  if (mode === "webgl" && arena.metrics().renderer !== "webgl")
    throw Error("WebGL did not start");
  const fixture = visualFixture(100);
  const player = {
    ...fixture.players[0]!,
    color: "#22d3ee",
    x: 800,
    y: 450,
    angle: 0,
    shielded: false,
    trail: [],
    bombReadyAtTick: 100 + BOMB_COOLDOWN_TICKS,
  };
  const base: Snapshot = {
    ...fixture,
    players: [player],
    bombs: [],
    blasts: [],
    pickups: [],
    portalPairs: [],
    gravityFields: [],
  };
  const read = () => readArenaPixels(canvas, renderer);
  return { mode, arena, canvas, renderer, fixture, player, base, read };
}

type Fixture = Awaited<ReturnType<typeof prepare>>;

function arcCounter({ renderer, canvas }: Fixture, ready: Uint8Array) {
  const countArc = (pixels: Uint8Array) => {
    let count = 0;
    for (let y = 422; y < 479; y++)
      for (let x = 772; x < 829; x++) {
        const radius = Math.hypot(x - 800, y - 450);
        if (radius < RELOAD_RING_RADIUS - 2 || radius > RELOAD_RING_RADIUS + 2)
          continue;
        const offset = pixelOffset(canvas, renderer, x, y);
        if (
          pixels[offset + 1]! > ready[offset + 1]! + 60 &&
          pixels[offset + 2]! > ready[offset + 2]! + 60
        )
          count++;
      }
    return count;
  };
  return countArc;
}

function checkProgress(fixture: Fixture, theme: "neon-pixel" | "clean-neon") {
  const { arena, mode, player, base, read } = fixture;
  const paint = (snapshot: Snapshot, now = 1000) => {
    arena.render(snapshot, now, themes[theme], "reload-ring-browser");
    return read();
  };
  const equal = (a: Uint8Array, b: Uint8Array, message: string) => {
    if (!a.every((v, i) => v === b[i]))
      throw Error(`${mode}/${theme}: ${message}`);
  };
  const ready = paint({
    ...base,
    players: [{ ...player, bombReadyAtTick: 0 }],
  });
  const full = paint(base);
  const halfway = { ...base, tick: 100 + BOMB_COOLDOWN_TICKS / 2 };
  const half = paint(halfway);
  const countArc = arcCounter(fixture, ready);
  const fullPixels = countArc(full),
    halfPixels = countArc(half);
  // At least half the nominal two-pixel arc area must brighten over the existing portrait glow.
  if (
    fullPixels < Math.PI * RELOAD_RING_RADIUS * 2 ||
    halfPixels < fullPixels * 0.35 ||
    halfPixels > fullPixels * 0.65
  )
    throw Error(`Arc does not drain: ${fullPixels}/${halfPixels}`);
  equal(half, paint(halfway, 5000), "wall time changed paused cooldown");
  equal(
    half,
    paint({ ...base, presentationTick: halfway.tick }),
    "world presentation time ignored",
  );
  equal(
    half,
    paint({
      ...base,
      presentationTick: 100,
      players: [{ ...player, presentationTick: halfway.tick }],
    }),
    "rider presentation time ignored",
  );
  const fractional = paint({ ...base, tick: halfway.tick + 0.75 });
  if (fractional.every((v, i) => v === half[i]))
    throw Error("Fractional cooldown does not move");
  equal(full, paint(base), "rollback did not restore full cooldown");
  equal(
    ready,
    paint({ ...base, tick: player.bombReadyAtTick }),
    "ring remains when ready",
  );
  equal(
    ready,
    paint({ ...base, phase: "countdown" }),
    "ring remains outside play",
  );
  arena.reset();
  const dead = { ...player, alive: false };
  const crashed = paint({ ...base, players: [dead] });
  equal(
    crashed,
    paint({ ...base, players: [{ ...dead, bombReadyAtTick: 0 }] }),
    "dead rider retains reload ring",
  );
  arena.reset();
  equal(full, paint(base), "reset lost cooldown");
  return { theme, fullPixels, halfPixels };
}

function drawStrip({ arena, base, fixture, player }: Fixture) {
  // Visual review strip: full, 3/4, 1/2, 1/4 and ready in their ordinary rider colors.
  const strip = {
    ...base,
    players: fixture.players.map((p, i) => ({
      ...player,
      id: p.id,
      slot: p.slot,
      avatarId: p.avatarId,
      color: p.color,
      x: 240 + i * 280,
      bombReadyAtTick: 100 + BOMB_COOLDOWN_TICKS * (1 - i / 4),
    })),
  };
  arena.render(strip, 1000, themes["neon-pixel"], "reload-ring-browser");
}

export async function checkReload(mode: Mode) {
  const fixture = await prepare(mode);
  const { arena, canvas } = fixture;
  const results = [];
  for (const theme of ["neon-pixel", "clean-neon"] as const) {
    results.push(checkProgress(fixture, theme));
  }
  drawStrip(fixture);
  Reflect.set(window, "disposeReloadCheck", () => {
    arena.destroy();
    canvas.remove();
  });
  return results;
}
