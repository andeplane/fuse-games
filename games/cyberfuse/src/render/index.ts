import { loadCyberArt } from "../art/sprites.js";
import {
  DOGFIGHTS,
  KEY_SPRITES,
  PROP_DEFS,
  getMission,
  getCampaignForMission,
} from "../campaign/index.js";
import type { MissionState } from "../sim/index.js";
import { SIM_HZ } from "../sim/types.js";
import { visibleTile } from "../sim/space.js";
import {
  TILE_H,
  TILE_W,
  cameraPanels,
  followedActors,
  frameCamera,
  type Actor,
  type Panel,
} from "./camera.js";
import {
  drawDeck,
  drawDeckLight,
  drawHelmetLight,
  drawStructure,
  lightPool,
  type Art,
} from "./deck.js";
import { drawOperator, drawPickup, drawShot } from "./subjects.js";
import { Materials } from "./materials.js";
import { Vapor } from "./vapor.js";

interface Drawable {
  x: number;
  y: number;
  paint(): void;
}

function fieldOfView(
  world: MissionState,
  camera: ReturnType<typeof frameCamera>,
) {
  const x0 = Math.max(0, Math.floor(camera.left / TILE_W) - 1);
  const y0 = Math.max(0, Math.floor(camera.top / TILE_H) - 1);
  const x1 = Math.min(
    world.width,
    Math.ceil((camera.left + camera.width) / TILE_W) + 1,
  );
  const y1 = Math.min(
    world.height,
    Math.ceil((camera.top + camera.height) / TILE_H) + 3,
  );
  const cols = x1 - x0;
  const visible = new Uint8Array(cols * (y1 - y0));

  return { x0, x1, y0, y1, cols, visible };
}

type ViewField = ReturnType<typeof fieldOfView>;

function visiblePoint(field: ViewField, x: number, y: number) {
  const { x0, x1, y0, y1, cols, visible } = field;
  const col = Math.floor(x / TILE_W),
    row = Math.floor(y / TILE_H);
  return (
    col >= x0 &&
    col < x1 &&
    row >= y0 &&
    row < y1 &&
    visible[(row - y0) * cols + col - x0] === 1
  );
}

function collectObjects(
  ctx: CanvasRenderingContext2D,
  art: Art,
  world: MissionState,
  keyStyle: number,
  field: ViewField,
  me?: string,
) {
  const { y0, y1 } = field;
  const campaign = world.campaign < 0 ? undefined : world.campaign;
  const characters =
    world.mode === "campaign"
      ? getCampaignForMission(world.mission, campaign).characters
      : [];
  const rowObjects = Array.from({ length: y1 - y0 }, (): Drawable[] => []);

  const add = (x: number, y: number, paint: () => void) => {
    if (!visiblePoint(field, x, y)) return;
    rowObjects[Math.floor(y / TILE_H) - y0]!.push({ x, y, paint });
  };
  const seats = world.actors
    .filter((actor) => actor.seat !== null)
    .map((actor) => actor.id);
  for (const prop of world.props) {
    const def = PROP_DEFS[prop.objectIndex];
    const frame = prop.hp > 0 || def?.hp === 0 ? def?.sprite : def?.wreck;
    if (frame)
      add(prop.x, prop.y, () =>
        art.drawSprite(ctx, frame.id, prop.x + frame.dx, prop.y + frame.dy),
      );
  }
  for (const key of world.keys) {
    const colors = { yellow: 0, green: 1, blue: 2, red: 3 };
    const frame =
      KEY_SPRITES[Math.abs(keyStyle) % KEY_SPRITES.length]?.[colors[key.color]];
    if (!frame) continue;
    add(key.x, key.y, () => {
      lightPool(ctx, key.x, key.y, 6, 3.5, "rgba(248,214,136,.24)");
      art.drawSprite(ctx, frame.id, key.x + frame.dx, key.y + frame.dy);
    });
  }
  for (const item of world.items)
    add(item.x, item.y, () => drawPickup(ctx, art, item, world));
  for (const actor of world.actors)
    add(actor.x, actor.y, () =>
      drawOperator(
        ctx,
        art,
        actor,
        world,
        seats.indexOf(actor.id),
        characters[actor.characterIndex],
        me,
      ),
    );
  for (const shot of world.shots)
    if (shot.kind !== "gas")
      add(shot.x, shot.y, () => drawShot(ctx, art, shot));

  return rowObjects;
}

interface Brushes {
  ctx: CanvasRenderingContext2D;
  art: Art;
  materials: Materials;
  vapor: Vapor;
}

function paintTerrain(
  { ctx, art, materials, vapor }: Brushes,
  field: ViewField,
  party: Actor[],
  world: MissionState,
  spec: ReturnType<typeof getMission>,
  ground: Path2D,
) {
  const { x0, x1, y0, y1, cols, visible } = field;
  for (let row = y0; row < y1; row++) {
    for (let col = x0; col < x1; col++) {
      const sight = party.some((eye) => visibleTile(world, eye, col, row));
      if (!sight || world.decor[row]?.[col] === " ") continue;
      visible[(row - y0) * cols + col - x0] = 1;
      drawDeck(ctx, art, materials, world, spec, col, row);
      if (world.tiles[row]?.[col] !== "#")
        ground.rect(col * TILE_W, row * TILE_H, TILE_W, TILE_H);
    }
  }
  ctx.save();
  ctx.clip(ground);
  for (let row = y0; row < y1; row++)
    for (let col = x0; col < x1; col++)
      if (visible[(row - y0) * cols + col - x0])
        drawDeckLight(ctx, world, spec.altRange, col, row);
  for (const eye of party)
    if (eye.hp > 0) drawHelmetLight(ctx, eye.x, eye.y - 1.5, eye.dir);
  vapor.draw(
    ctx,
    world.shots.filter((shot) => {
      if (shot.kind !== "gas") return false;
      return visiblePoint(field, shot.x, shot.y);
    }),
  );
  ctx.restore();
}

function paintWorld(
  ctx: CanvasRenderingContext2D,
  art: Art,
  materials: Materials,
  vapor: Vapor,
  panel: Panel<Actor>,
  world: MissionState,
  me?: string,
): void {
  const { width, height, party, localZoom } = panel;
  const camera = frameCamera(world, party, width, height, localZoom);
  const zoom = camera.zoom;
  const field = fieldOfView(world, camera);
  const { x0, x1, y0, y1, cols, visible } = field;
  const campaign = world.campaign < 0 ? undefined : world.campaign;
  const spec =
    world.mode === "dogfight"
      ? DOGFIGHTS[world.mission % DOGFIGHTS.length]!
      : getMission(world.mission, campaign);
  const ground = new Path2D();
  ctx.save();
  ctx.scale(zoom, zoom);
  ctx.translate(-camera.left, -camera.top);
  ctx.imageSmoothingEnabled = true;
  paintTerrain(
    { ctx, art, materials, vapor },
    field,
    party,
    world,
    spec,
    ground,
  );
  const rowObjects = collectObjects(ctx, art, world, spec.keyStyle, field, me);
  for (let row = y0; row < y1; row++) {
    for (let col = x0; col < x1; col++) {
      if (visible[(row - y0) * cols + col - x0])
        drawStructure(ctx, art, materials, world, spec, col, row);
    }
    // Sorting at the floor contact point keeps nearer actors and equipment in front.
    rowObjects[row - y0]!.sort((a, b) => a.y - b.y || a.x - b.x).forEach(
      (item) => item.paint(),
    );
  }
  ctx.restore();
}

function fitCanvas(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  pixelRatio: number,
) {
  const ratio = Math.max(
    1,
    Math.min(pixelRatio, 3, Math.sqrt(8300000 / (width * height))),
  );
  const w = Math.max(1, Math.round(width * ratio));
  const h = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
}

function canBlend(
  world: MissionState,
  latest: MissionState | undefined,
  elapsed: number,
) {
  return (
    latest &&
    world.seed === latest.seed &&
    world.mission === latest.mission &&
    world.mode === latest.mode &&
    world.campaign === latest.campaign &&
    elapsed > 0 &&
    elapsed <= 8
  );
}

function blendActors(
  previous: MissionState,
  latest: MissionState,
  t: number,
): MissionState {
  const source = new Map(previous.actors.map((actor) => [actor.id, actor]));
  return {
    ...latest,
    actors: latest.actors.map((actor) => {
      const old = source.get(actor.id);
      if (
        !old ||
        old.hp <= 0 ||
        actor.hp <= 0 ||
        Math.hypot(actor.x - old.x, actor.y - old.y) > 24
      )
        return actor;
      return {
        ...actor,
        x: old.x + (actor.x - old.x) * t,
        y: old.y + (actor.y - old.y) * t,
      };
    }),
  };
}

interface Frame {
  latest: MissionState | undefined;
  previous: MissionState | undefined;
  local: string | undefined;
  blendMs: number;
  changedAt: number;
  loading: boolean;
}

function setFrame(
  frame: Frame,
  world: MissionState,
  me: string | undefined,
  clock: Performance,
) {
  const { latest } = frame;
  if (latest !== world) {
    const elapsed = latest ? world.tick - latest.tick : 0;
    frame.previous = canBlend(world, latest, elapsed) ? latest : undefined;
    frame.blendMs = frame.previous
      ? Math.min(38, (elapsed * 1000) / SIM_HZ)
      : 0;
    frame.changedAt = clock.now();
  }
  frame.latest = world;
  frame.local = me;
}

function drawFrame(
  {
    ctx,
    art,
    materials,
    vapor,
  }: Omit<Brushes, "art"> & { art: Art | undefined },
  { width, height, now }: { width: number; height: number; now: number },
  { latest, previous, local, blendMs, changedAt, loading }: Frame,
  schedule: () => void,
  usePhoneCamera: () => boolean,
) {
  if (art && latest) {
    let view = latest;
    const t = blendMs > 0 ? Math.max(0, (now - changedAt) / blendMs) : 1;
    if (previous && t < 1) {
      view = blendActors(previous, latest, t);
      schedule();
    }
    for (const panel of cameraPanels(
      followedActors(view, local),
      width,
      height,
      !!local && usePhoneCamera(),
    )) {
      ctx.save();
      ctx.translate(panel.x, panel.y);
      ctx.beginPath();
      ctx.rect(0, 0, panel.width, panel.height);
      ctx.clip();
      paintWorld(ctx, art, materials, vapor, panel, view, local);
      ctx.restore();
    }
  } else {
    ctx.fillStyle = "#b3d3d3";
    ctx.font = "13px monospace";
    ctx.textAlign = "center";
    ctx.fillText(
      loading
        ? "Loading mission art…"
        : "Mission art unavailable · tap to retry",
      width / 2,
      height / 2,
    );
  }
}

/** The renderer reads the most recent simulation view. Resize and atlas completion may redraw that view. */
export function createScene(
  canvas: HTMLCanvasElement,
  usePhoneCamera: () => boolean = () => false,
) {
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const doc = canvas.ownerDocument;
  const window = doc.defaultView!;
  const materials = new Materials(doc);
  const vapor = new Vapor(doc);
  let art: Art | undefined;
  const frame: Frame = {
    latest: undefined,
    previous: undefined,
    local: undefined,
    changedAt: 0,
    blendMs: 0,
    loading: false,
  };
  let requested = 0;
  let onscreen = true;
  let stopped = false;

  function schedule(): void {
    if (!stopped && !requested && onscreen && !doc.hidden)
      requested = window.requestAnimationFrame(paint);
  }

  function paint(now: number): void {
    requested = 0;
    if (stopped || !onscreen || doc.hidden) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < 1 || height < 1) return;
    fitCanvas(ctx, canvas, width, height, window.devicePixelRatio);
    ctx.fillStyle = "#0b141d";
    ctx.fillRect(0, 0, width, height);
    drawFrame(
      { ctx, art, materials, vapor },
      { width, height, now },
      frame,
      schedule,
      usePhoneCamera,
    );
  }

  function load(): void {
    if (frame.loading || art || stopped) return;
    frame.loading = true;
    void loadCyberArt()
      .then((loaded) => {
        if (!stopped) art = loaded;
      })
      .catch(() => {
        // The original world remains authoritative while the player retries the atlas.
      })
      .finally(() => {
        frame.loading = false;
        schedule();
      });
  }
  canvas.addEventListener("click", load);
  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  const visibility = new IntersectionObserver(([entry]) => {
    onscreen = entry?.isIntersecting ?? false;
    if (onscreen) schedule();
  });
  visibility.observe(canvas);
  doc.addEventListener("visibilitychange", schedule);
  load();
  return {
    draw(world: MissionState, me?: string) {
      setFrame(frame, world, me, window.performance);
      schedule();
    },
    dispose() {
      stopped = true;
      frame.latest = undefined;
      frame.previous = undefined;
      window.cancelAnimationFrame(requested);
      observer.disconnect();
      visibility.disconnect();
      doc.removeEventListener("visibilitychange", schedule);
      canvas.removeEventListener("click", load);
    },
  };
}
