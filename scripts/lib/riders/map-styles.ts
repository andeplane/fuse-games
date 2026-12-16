import { mountWorldArena } from "../riders-render-fixture.js";
import { visualFixture } from "../benchmark-fixture.js";
import { themes } from "../../../games/fuse-riders/src/render/themes.js";
import {
  generateObstacles,
  obstacleVariant,
  ARENA_MAP_RECIPES,
} from "../../../games/fuse-riders/src/engine/arena-map.js";
import {
  fixedScenery,
  advanceScenery,
} from "../../../games/fuse-riders/src/engine/scenery-motion.js";
import {
  layRailway,
  railwayCars,
} from "../../../games/fuse-riders/src/engine/railway.js";

const maps = ["desert", "forest", "city", "drift", "trains"] as const;
type Mounted = Awaited<ReturnType<typeof mountWorldArena>>;

function checkReplacement({ arena, canvas }: Mounted) {
  // Same-count checkpoint/rollback replacement must repaint the former location.
  const variant = obstacleVariant({ id: 1, kind: "rock" })!;
  const probe = {
    ...visualFixture(40),
    players: [],
    bombs: [],
    blasts: [],
    pickups: [],
    gravityFields: [],
    obstacles: [],
    map: "desert" as const,
  };
  const crop = () => {
    const sample = document.createElement("canvas");
    sample.width = 120;
    sample.height = 120;
    sample
      .getContext("2d")!
      .drawImage(canvas, 340, 340, 120, 120, 0, 0, 120, 120);
    return sample.toDataURL();
  };
  arena.render(probe, 1000, themes["neon-pixel"], "replacement-probe");
  const empty = crop();
  const piece = {
    id: 1,
    kind: "rock" as const,
    x: 400,
    y: 400,
    halfWidth: variant.width / 2,
    halfHeight: variant.height / 2,
  };
  arena.render(
    { ...probe, obstacles: [piece] },
    1000,
    themes["neon-pixel"],
    "replacement-probe",
  );
  if (crop() === empty) throw Error("Obstacle sprite was invisible");
  arena.render(
    { ...probe, obstacles: [{ ...piece, x: 650 }] },
    1000,
    themes["neon-pixel"],
    "replacement-probe",
  );
  if (crop() !== empty)
    throw Error("Same-count replacement retained the old scenery");
  arena.reset();
}

function mapSnapshot(map: (typeof maps)[number]) {
  let seed = 292;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  const sampled = ARENA_MAP_RECIPES[map].species.length > 0;
  const railway = map === "trains" ? layRailway(random, []) : undefined;
  const tracks = railway?.tracks ?? [];
  const snapshot = {
    ...visualFixture(40),
    map,
    bombs: [],
    blasts: [],
    pickups: [],
    // The movers a map lays, advanced a little so the trains have left their sidings and the cross has drifted in.
    obstacles: sampled
      ? generateObstacles({
          map,
          random,
          keepClear: [],
          bounds: { minX: 60, minY: 60, maxX: 1540, maxY: 840 },
        })
      : (railway
          ? railwayCars(railway, 1)
          : fixedScenery(map, 1600, 900, 1)
        ).map((piece) => {
          for (let tick = 0; tick < 160; tick += 1)
            advanceScenery(piece, 1600, 900, tracks);
          return piece;
        }),
    tracks,
    ...(map === "drift" ? { openEdges: true, boundaryInset: 0 } : {}),
  };
  return snapshot;
}

function drawSheet(
  { arena, canvas }: Mounted,
  theme: (typeof themes)[keyof typeof themes],
) {
  const sheet = document.createElement("canvas");
  sheet.width = 960;
  sheet.height = maps.length * 570;
  const ctx = sheet.getContext("2d")!;
  for (const [index, map] of maps.entries()) {
    const snapshot = mapSnapshot(map);
    arena.reset();
    arena.render(snapshot, performance.now(), theme, "map-art");
    ctx.fillStyle = "#080e1c";
    ctx.fillRect(0, index * 570, 960, 570);
    ctx.fillStyle = "#ffffff";
    ctx.font = "16px monospace";
    ctx.fillText(
      `${map.toUpperCase()} / ${theme.id} / ${arena.metrics().renderer}`,
      16,
      index * 570 + 21,
    );
    ctx.drawImage(canvas, 0, index * 570 + 30, 960, 540);
    // A blast-cleared set must render without retaining obsolete scenery.
    arena.render(
      { ...snapshot, obstacles: [] },
      performance.now(),
      theme,
      "map-art",
    );
  }
  return sheet.toDataURL("image/png");
}

export async function checkStyles() {
  const pictures: { name: string; data: string }[] = [];
  for (const backend of ["auto", "canvas"] as const) {
    const { arena, canvas } = await mountWorldArena(backend, {
      clearPage: false,
      canvasStyle: "width:1600px;height:900px",
    });
    const expectedRenderer = backend === "auto" ? "webgl" : "canvas";
    if (arena.metrics().renderer !== expectedRenderer)
      throw Error(
        `Expected ${expectedRenderer}, got ${arena.metrics().renderer}`,
      );
    checkReplacement({ arena, canvas });
    for (const theme of Object.values(themes)) {
      pictures.push({
        name: `map-styles-${backend}-${theme.id}`,
        data: drawSheet({ arena, canvas }, theme),
      });
    }
    arena.destroy();
    canvas.remove();
  }
  return pictures;
}
