import { readArenaPixels } from "../riders-render-fixture.js";
import { createPhaserArena } from "../../../games/fuse-riders/src/render/phaser/arena.js";
import { visualFixture } from "../benchmark-fixture.js";
import { themes } from "../../../games/fuse-riders/src/render/themes.js";
import { checkPresentation } from "./presentation-recovery.js";

type Backend = "auto" | "canvas";

import { checkEarlyDisposal, checkAbortedTextures } from "./phaser-startup.js";
async function prepare(backend: Backend) {
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "position:fixed;inset:0;width:800px;height:450px";
  document.body.append(wrapper);
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 900;
  wrapper.append(canvas);
  const arena = createPhaserArena(canvas, { renderer: backend });
  await arena.ready;
  const now = performance.now();
  if (
    backend === "auto" &&
    !canvas.getContext("webgl")?.getContextAttributes()?.antialias
  )
    throw Error("WebGL trail antialiasing is disabled");
  if (!arena.metrics().defaultTextureGuard)
    throw Error("Default-texture boot guard (#127) did not install");
  const fixed = visualFixture(40);
  arena.render(fixed, now, themes["neon-pixel"], "cache-test");
  return { backend, wrapper, canvas, arena, fixed, now };
}

type Surface = Awaited<ReturnType<typeof prepare>>;
type Segment = Surface["fixed"]["players"][number]["trail"][number];

const settle = async () => {
  await new Promise<void>((r) =>
    requestAnimationFrame(() => requestAnimationFrame(() => r())),
  );
};
// A fixture containing just two bright, far-apart landmarks verifies world-to-pixel mapping
// on both actual rendering backends; extra segments exercise the trail vertex buffer.

function landmarkProbe({ fixed, canvas, arena, now }: Surface) {
  const checkLandmarks = (label: string, extra: Segment[] = []) => {
    const marker = {
      ...fixed,
      players: fixed.players.slice(0, 1).map((p) => ({
        ...p,
        alive: true,
        shielded: false,
        x: 500,
        y: 400,
        trail: [
          ...extra,
          {
            x1: 100,
            y1: 100,
            x2: 300,
            y2: 100,
            createdTick: 39,
            expiresAtTick: 100,
          },
          {
            x1: 1200,
            y1: 800,
            x2: 1400,
            y2: 800,
            createdTick: 40,
            expiresAtTick: 100,
          },
        ],
      })),
      pickups: [],
      bombs: [],
      blasts: [],
    };
    arena.render(marker, now, themes["neon-pixel"], "sizing-markers");
    for (const [x, y] of [
      [200, 100],
      [1300, 800],
    ] as const) {
      const px = Math.floor((x * canvas.width) / 1600),
        py = Math.floor((y * canvas.height) / 900);
      const pixel = readArenaPixels(canvas, arena.metrics().renderer, [
        px,
        py,
        1,
        1,
      ]);
      if (Math.max(...pixel.slice(0, 3)) < 100)
        throw Error(`World landmark missing ${label} at ${x},${y}: ${pixel}`);
    }
  };
  return checkLandmarks;
}

async function checkSize(
  { wrapper, canvas, arena, now, fixed }: Surface,
  checkLandmarks: ReturnType<typeof landmarkProbe>,
) {
  for (const [w, h] of [
    [800, 450],
    [1200, 675],
    [400, 225],
  ] as const) {
    wrapper.style.width = `${w}px`;
    wrapper.style.height = `${h}px`;
    await settle();
    arena.render(fixed, now, themes["neon-pixel"], "cache-test");
    if (
      canvas.width !== w * devicePixelRatio ||
      canvas.height !== h * devicePixelRatio
    )
      throw Error(
        `DPR sizing failed: ${canvas.width}x${canvas.height} at ${w}x${h} DPR ${devicePixelRatio}`,
      );
    checkLandmarks("after resize");
  }
}

function checkTrailHistory({ arena, now, fixed }: Surface) {
  arena.render(fixed, now, themes["neon-pixel"], "cache-test");
  const stableHistoryBuilds = arena.metrics().trailHistoryBuilds;
  for (let frame = 1; frame <= 12; frame++) {
    const moving = {
      ...fixed,
      tick: 40 + frame / 20,
      players: fixed.players.map((p) => ({
        ...p,
        x: p.x + frame / 10,
        trail: p.trail.map((segment, index) =>
          index === p.trail.length - 1
            ? { ...segment, x2: segment.x2 + frame / 10 }
            : { ...segment },
        ),
      })),
    };
    arena.render(moving, now + frame * 16, themes["neon-pixel"], "cache-test");
  }
  if (arena.metrics().trailHistoryBuilds !== stableHistoryBuilds)
    throw Error("Fractional presentation rebuilt stable trail history");
  const clipped = {
    ...fixed,
    players: fixed.players.map((p, index) =>
      index ? p : { ...p, trail: p.trail.slice(1) },
    ),
  };
  arena.render(clipped, now + 220, themes["neon-pixel"], "cache-test");
  if (arena.metrics().trailHistoryBuilds !== stableHistoryBuilds + 1)
    throw Error("Trail expiry did not refresh geometry");
}

function checkParticles({ arena, now }: Surface) {
  arena.reset();
  for (let tick = 0; tick < 30; tick++)
    arena.render(
      visualFixture(tick),
      now + tick * 16,
      themes["neon-pixel"],
      "epoch1:match",
    );
  // Blast sparks are now sampled geometry; only rider deaths use the bounded particle emitter.
  const death = visualFixture(30);
  arena.render(
    {
      ...death,
      players: death.players.map((p) => ({ ...p, alive: false })),
    },
    now + 480,
    themes["neon-pixel"],
    "epoch1:match",
  );
  const active = arena.metrics();
  if (active.automaticLoopRunning) throw Error("Two render loops");
  if (active.particles <= 0 || active.particles > 480)
    throw Error("Particles not bounded/emitting");
  arena.reset();
  if (arena.metrics().particles !== 0) throw Error("Reset retained effects");
  arena.render(
    { ...visualFixture(36), boundaryInset: 100 },
    now + 500,
    themes["clean-neon"],
    "epoch2:match",
  );
  if (arena.metrics().particles !== 0)
    throw Error("New epoch replayed old bursts");
  return active;
}

async function checkContextLoss(
  { arena, canvas, now, backend }: Surface,
  checkLandmarks: ReturnType<typeof landmarkProbe>,
) {
  const gl = backend === "auto" ? canvas.getContext("webgl") : null;
  const extension = gl?.getExtension("WEBGL_lose_context");
  let restored = false;
  if (extension) {
    const wait = (event: string) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error(`${event} timed out`)),
          4000,
        );
        canvas.addEventListener(
          event,
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
    const lost = wait("webglcontextlost");
    extension.loseContext();
    await lost;
    arena.render(
      visualFixture(37),
      now + 550,
      themes["clean-neon"],
      "epoch2:match",
    );
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
    const restore = wait("webglcontextrestored");
    extension.restoreContext();
    await restore;
    arena.render(
      visualFixture(38),
      now + 600,
      themes["clean-neon"],
      "epoch2:match",
    );
    const pixel = new Uint8Array(4);
    gl!.readPixels(200, 200, 1, 1, gl!.RGBA, gl!.UNSIGNED_BYTE, pixel);
    if (pixel[0]! + pixel[1]! + pixel[2]! === 0)
      throw Error("Restored renderer remained blank");
    // Trails come back after restore, including through a grown vertex buffer.
    checkLandmarks("after context restore");
    const zigzag: Segment[] = [];
    for (let i = 0; i < 1200; i++)
      zigzag.push({
        x1: 100 + i,
        y1: i % 2 ? 600 : 300,
        x2: 101 + i,
        y2: i % 2 ? 300 : 600,
        createdTick: 39,
        expiresAtTick: 100,
      });
    checkLandmarks("with a grown trail buffer", zigzag);
    restored = true;
  }
  return restored;
}

export async function checkPhaser(recoveryBudgetMs: number) {
  const results = [];
  await checkAbortedTextures();
  await checkEarlyDisposal();
  for (const backend of ["auto", "canvas"] as const) {
    const surface = await prepare(backend);
    const { arena, wrapper } = surface;
    const checkLandmarks = landmarkProbe(surface);
    await checkSize(surface, checkLandmarks);
    checkTrailHistory(surface);
    const active = checkParticles(surface);
    const restored = await checkContextLoss(surface, checkLandmarks);
    results.push({
      backend: active.renderer,
      objects: active.objects,
      particles: active.particles,
      contextRestored: restored,
    });
    arena.destroy();
    arena.destroy();
    wrapper.remove();
  }
  await checkPresentation(recoveryBudgetMs);
  const { checkPresentationLifecycle } = (await import(
    String("/scripts/presentation-lifecycle.ts")
  )) as typeof import("../../presentation-lifecycle.js");
  await checkPresentationLifecycle();
  return results;
}
