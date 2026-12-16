import { createPhaserArena } from "../../../games/fuse-riders/src/render/phaser/arena.js";
import { visualFixture } from "../benchmark-fixture.js";
import { themes } from "../../../games/fuse-riders/src/render/themes.js";

type Backend = "auto" | "canvas";
type Theme = (typeof themes)[keyof typeof themes];
import { crossScreenPoint } from "../../../games/fuse-riders/src/render/arena-views.js";

type Picture = { name: string; data: string };

const maps = ["classic", "wrap", "cross", "forest", "city", "desert"] as const;
type MapName = (typeof maps)[number];

const settle = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

async function prepareArena(backend: Backend) {
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "width:450px;height:800px";
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 900;
  canvas.style.objectFit = "cover";
  wrapper.append(canvas);
  document.body.append(wrapper);
  const arena = createPhaserArena(canvas, {
    renderer: backend,
    rotateToFit: true,
  });
  await arena.ready;
  const fixture = visualFixture(100);
  const points = [
    [200, 100],
    [1300, 100],
    [200, 800],
    [1300, 800],
  ];
  const fixed = {
    ...fixture,
    bombs: [],
    blasts: [],
    pickups: [],
    obstacles: [],
    players: [
      {
        ...fixture.players[0]!,
        x: 500,
        y: 400,
        shielded: false,
        angle: 0,
        trail: points.map(([x, y]) => ({
          x1: x! - 50,
          y1: y!,
          x2: x! + 50,
          y2: y!,
          createdTick: 99,
          expiresAtTick: 200,
        })),
      },
    ],
  };
  return { arena, canvas, wrapper, backend, fixed, points };
}

type Surface = Awaited<ReturnType<typeof prepareArena>>;

async function checkLobbyTransition({
  arena,
  canvas,
  backend,
  fixed,
}: Surface) {
  // The online lobby now boots this same arena in cover mode. Play and replay
  // must switch to contain even when changing fit mode does not resize the element.
  for (const fit of ["cover", "contain", "cover", "contain"]) {
    canvas.style.objectFit = fit;
    await settle();
    arena.render(fixed, 1000, themes["neon-pixel"], "lobby-to-play");
    if (canvas.height > canvas.width !== (fit === "contain"))
      throw Error(
        `Stale ${fit} sizing after lobby/play transition: ${backend}`,
      );
  }
}

function project(map: MapName, rotated: boolean) {
  const screen = (x: number, y: number) => {
    const p =
      map === "cross"
        ? crossScreenPoint(x, y, 1600, 900)
        : { x: x / 1600, y: y / 900 };
    return rotated
      ? { x: (1 - p.y) * 900, y: p.x * 1600 }
      : { x: p.x * 1600, y: p.y * 900 };
  };
  return screen;
}

function capturePatches(
  { backend, points, canvas }: Surface,
  map: MapName,
  rotated: boolean,
) {
  if (
    canvas.width !== (rotated ? 900 : 1600) ||
    canvas.height !== (rotated ? 1600 : 900)
  )
    throw Error(`Backing ${canvas.width}x${canvas.height}`);
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext("2d")!;
  ctx.drawImage(canvas, 0, 0);
  const screen = project(map, rotated);
  for (const [x, y] of points) {
    const p = screen(x!, y!);
    const pixel = ctx.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
    if (Math.max(...pixel.slice(0, 3)) < 100)
      throw Error(
        `Missing trail ${backend}/${map}/${rotated} at ${x},${y}: ${pixel}`,
      );
  }
  const rider = screen(500, 400);
  const patches = [
    ctx.getImageData(
      Math.round(rider.x) - 12,
      Math.round(rider.y) - 12,
      24,
      24,
    ),
    ctx.getImageData(
      Math.round(rider.x) - 80,
      Math.round(rider.y) - 34,
      160,
      15,
    ),
  ];
  return { patches, copy };
}

function checkUpright(
  patches: ImageData[],
  upright: ImageData[],
  scene: Scene,
) {
  const { backend, theme, map } = scene;
  for (const [i, patch] of patches.entries()) {
    let delta = 0;
    for (let j = 0; j < patch.data.length; j++)
      delta += Math.abs(patch.data[j]! - upright[i]!.data[j]!);
    const mean = delta / patch.data.length;
    if (mean > 18)
      throw Error(
        `Upright ${i === 0 ? "avatar" : "labels"} differ ${mean}: ${backend}/${theme.id}/${map}`,
      );
  }
}

type Scene = { backend: Backend; theme: Theme; map: MapName };

async function checkMap(
  surface: Surface,
  theme: Theme,
  map: MapName,
  results: Picture[],
) {
  const { arena, wrapper, fixed, backend } = surface;
  const snapshot = { ...fixed, map };
  let upright: ImageData[] = [];
  for (const rotated of [false, true, false]) {
    wrapper.style.width = rotated ? "450px" : "800px";
    wrapper.style.height = rotated ? "800px" : "450px";
    await settle();
    arena.render(snapshot, 1000, theme, "portrait-fixture");
    const { patches, copy } = capturePatches(surface, map, rotated);
    if (!rotated) upright = patches;
    else checkUpright(patches, upright, { backend, theme, map });
    if (rotated && map === "classic")
      results.push({
        name: `${backend}-${theme.id}`,
        data: copy.toDataURL(),
      });
  }
}

export async function checkPortrait() {
  document.body.replaceChildren();
  const results: Picture[] = [];
  for (const backend of ["auto", "canvas"] as const) {
    const surface = await prepareArena(backend);
    const { fixed, arena, wrapper } = surface;
    const source = JSON.stringify(fixed);
    await checkLobbyTransition(surface);
    for (const theme of Object.values(themes))
      for (const map of maps) await checkMap(surface, theme, map, results);
    if (JSON.stringify(fixed) !== source)
      throw Error("Rendering mutated the snapshot");
    if (arena.metrics().automaticLoopRunning)
      throw Error("Independent loop started");
    arena.destroy();
    wrapper.remove();
  }
  return results;
}
