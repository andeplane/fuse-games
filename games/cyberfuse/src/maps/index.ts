import { tileX, tileY } from "../sim/space.js";
import { TILE_WIDTH, TILE_HEIGHT } from "../sim/types.js";
import { CAPACITY } from "../capacity.js";
import {
  DOGFIGHTS,
  getCampaignForMission,
  getMission,
  type Character,
  type Mission,
} from "../campaign/index.js";
import {
  DosRandom,
  FLOOR,
  SIZE,
  access,
  at,
  geometry,
  type Geometry,
  type Point,
} from "./layout.js";
import { placeObjects, rows, terrain } from "./placement.js";
import { enemyCount } from "../options/index.js";
import {
  ACTOR_HALF_HEIGHT,
  ACTOR_HALF_WIDTH,
  overlapsExact,
} from "../sim/geometry.js";

export { DosRandom, geometry } from "./layout.js";
export type { Bounds, Color, Point } from "./layout.js";

interface Spawn extends Point {
  pixelX: number;
  pixelY: number;
}
interface Enemy extends Spawn, Character {
  characterIndex: number;
  role: "guard" | "scout" | "heavy";
  weapon: number;
  objectiveIndex?: number;
}

function actorFits(map: Geometry, px: number, py: number) {
  for (const dx of [-ACTOR_HALF_WIDTH, 0, ACTOR_HALF_WIDTH])
    for (const dy of [-ACTOR_HALF_HEIGHT, 0, ACTOR_HALF_HEIGHT]) {
      const tx = tileX(px + dx),
        ty = tileY(py + dy);
      if (
        tx < 0 ||
        ty < 0 ||
        tx >= SIZE ||
        ty >= SIZE ||
        map.blocked(at(tx, ty))
      )
        return false;
    }

  return true;
}

function spawnPicker(
  map: Geometry,
  objects: ReturnType<typeof placeObjects>,
  rng: DosRandom,
) {
  const taken = objects.props
    .filter((p) => p.impassable)
    .map((p) => ({ x: p.pixelX, y: p.pixelY, w: p.w, h: p.h }));
  for (const item of objects.items)
    if (item.solid) taken.push({ x: item.pixelX, y: item.pixelY, w: 8, h: 6 });
  function sample(
    px: number,
    py: number,
    check: (x: number, y: number) => boolean,
  ) {
    const x = tileX(px),
      y = tileY(py);
    if (!check(x, y)) return;
    if (!actorFits(map, px, py)) return;
    const point = { x: px, y: py };
    if (
      taken.some((p) =>
        overlapsExact(
          point,
          p,
          p.w + ACTOR_HALF_WIDTH,
          p.h + ACTOR_HALF_HEIGHT,
        ),
      )
    )
      return;
    taken.push({ ...point, w: ACTOR_HALF_WIDTH, h: ACTOR_HALF_HEIGHT });
    return { x, y, pixelX: px, pixelY: py };
  }

  return function spawn(accept: (x: number, y: number) => boolean): Spawn {
    for (let n = 0; n < 4096; n++) {
      const p = sample(
        rng.next(SIZE * TILE_WIDTH),
        rng.next(SIZE * TILE_HEIGHT),
        accept,
      );
      if (p) return p;
    }
    for (const check of [accept, () => true])
      for (let i = 0; i < SIZE * SIZE; i++) {
        const p = sample(
          (i % SIZE) * TILE_WIDTH + TILE_WIDTH / 2,
          Math.floor(i / SIZE) * TILE_HEIGHT + TILE_HEIGHT / 2,
          check,
        );
        if (p) return p;
      }
    throw new RangeError("Mission has no free actor spawn");
  };
}

function placeActorObjectives({
  map,
  objects,
  mission,
  characters,
  spawn,
  enemy,
}: {
  map: Geometry;
  objects: ReturnType<typeof placeObjects>;
  mission: Mission;
  characters: Character[];
  spawn: ReturnType<typeof spawnPicker>;
  enemy: (indices: number[], objectiveIndex?: number) => boolean;
}) {
  let prisoner = false;
  for (const [index, o] of objects.objectives.entries()) {
    if (o.kind === "kill") {
      let placed = 0;
      for (let j = 0; j < o.count; j++)
        if (enemy(mission.specials, index)) placed++;
      o.count = placed;
      o.required = Math.min(o.required, placed);
    }
    if (o.kind === "rescue") {
      o.required = o.count = prisoner ? 0 : 1;
      if (prisoner) continue;
      prisoner = true;
      const p = spawn(
        (x, y) => map.accessCount <= 1 || access(map.cells[at(x, y)]!) > 0,
      );
      const c = characters[o.index % characters.length];
      objects.items.push({
        ...p,
        kind: "hostage",
        hp: c?.hp ?? 40,
        objectiveIndex: index,
        sprite: c?.face ?? 0,
        solid: false,
        objectFlags: 0,
      });
    }
  }
}

/** Actor spawn positions are sampled after the original DOS game reseeds from its clock.
 * Fuse derives this second stream from the match seed so a replay can rebuild the initial world.
 * Tile indices and the precise pixel placement are both retained. */
function placeActors(
  map: Geometry,
  objects: ReturnType<typeof placeObjects>,
  mission: Mission,
  characters: Character[],
  rng: DosRandom,
  dogfight: boolean,
  seatCount: number,
  density: number,
) {
  const spawn = spawnPicker(map, objects, rng);
  const spawns: Spawn[] = [],
    enemies: Enemy[] = [];
  function enemy(indices: number[], objectiveIndex?: number) {
    if (!indices.length || !characters.length) return false;
    const characterIndex =
      indices[rng.next(indices.length)]! % characters.length;
    const c = characters[characterIndex]!;
    const point = spawn((x, y) =>
      spawns
        .slice(0, 2)
        .every(
          (p) =>
            Math.max(
              Math.abs(p.x - x) * TILE_WIDTH,
              Math.abs(p.y - y) * TILE_HEIGHT,
            ) >= 150,
        ),
    );
    enemies.push({
      ...point,
      ...c,
      weapon: c.gun,
      role: c.hp >= 100 ? "heavy" : c.speed > 256 ? "scout" : "guard",
      characterIndex,
      ...(objectiveIndex === undefined ? {} : { objectiveIndex }),
    });
    return true;
  }
  placeActorObjectives({ map, objects, mission, characters, spawn, enemy });
  for (let n = 0; n < seatCount; n++)
    spawns.push(spawn((x, y) => map.cells[at(x, y)] === FLOOR));
  if (!dogfight && mission.enemies.length)
    for (let n = 0; n < enemyCount(mission.enemyDensity, density); n++)
      enemy(mission.enemies);
  return { spawns, enemies };
}

export function buildMission(
  missionIndex: number,
  seed: number,
  dogfight = false,
  campaign?: number,
  layoutSeed = 0,
  seatCount: number = CAPACITY,
  density = 100,
) {
  if (!Number.isInteger(seatCount) || seatCount < 1 || seatCount > CAPACITY)
    throw new RangeError(`Expected 1–${CAPACITY} operators`);
  const owner = dogfight
    ? undefined
    : getCampaignForMission(missionIndex, campaign);
  const mission = dogfight
    ? DOGFIGHTS[missionIndex % DOGFIGHTS.length]!
    : getMission(missionIndex, campaign);
  const localIndex = owner?.missions.indexOf(mission) ?? 0;
  const rng = new DosRandom(layoutSeed + localIndex * 10);
  const map = geometry(mission, rng);
  const objects = placeObjects(map, mission, rng);
  const actorStream = new DosRandom((seed ^ 0xa5264e17 ^ localIndex) >>> 0);
  const actors = placeActors(
    map,
    objects,
    mission,
    owner?.characters ?? [],
    actorStream,
    dogfight,
    seatCount,
    density,
  );
  return {
    ...actors,
    ...objects,
    tiles: terrain(map),
    decor: rows(map.decor, (v) => v),
    doors: map.doors,
    exit: map.exit,
    left: map.left,
    top: map.top,
    width: map.width,
    height: map.height,
  };
}
