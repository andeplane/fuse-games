import type { GameMap, LaneSide, Symmetry, Tile } from "./map-schema.js";
import { fail } from "./map-input.js";

function checkLaneSymmetry(
  map: GameMap,
  symmetry: Symmetry,
  image: (t: Tile) => Tile,
  key: (t: Tile) => number,
) {
  const keysOf = (tiles: readonly Tile[]) => tiles.map(key).join();
  const slots = (side: LaneSide | undefined, turn: boolean) =>
    side === undefined
      ? ""
      : keysOf([...side.towers, side.gate].map(turn ? image : (t) => t));
  for (const lane of map.lanes) {
    const path = keysOf(lane.path.map(image).reverse());
    // A half turn swaps top and bot; a mirror keeps each lane's name.
    const name =
      symmetry === "mirror" || lane.name === "mid"
        ? lane.name
        : lane.name === "top"
          ? "bot"
          : "top";
    const twin = map.lanes.find((other) => keysOf(other.path) === path);
    if (
      twin?.name !== name ||
      [0, 1].some(
        (team) =>
          slots(lane.sides[team], true) !== slots(twin.sides[1 - team], false),
      )
    )
      fail(`symmetry: the ${lane.name} lane has no image`);
  }
}
type SymmetryTransform = {
  image: (spot: Tile) => Tile;
  key: (spot: Tile) => number;
};
const where = (t: Tile) => `(${t.x}, ${t.y})`;
function checkTerrain(map: GameMap, { image }: SymmetryTransform) {
  const { width, height } = map;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const to = image({ x, y });
      if (map.terrain[y]![x] !== map.terrain[to.y]![to.x])
        fail(`symmetry: terrain at ${where({ x, y })} differs from its image`);
    }
}

function checkSites(map: GameMap, { key, image }: SymmetryTransform) {
  const sites = new Map(map.sites.map((s) => [key(s), s]));
  for (const site of map.sites) {
    const other = sites.get(key(image(site)));
    if (
      other?.kind !== site.kind ||
      (site.kind === "fort" && other.seat !== (site.seat ^ 1))
    )
      fail(`symmetry: the ${site.kind} at ${where(site)} has no image`);
  }
}

/** Checks the map is its own image under `symmetry`, seat 2k's fort and side matching seat 2k + 1's. */
export function checkSymmetry(map: GameMap, symmetry: unknown): void {
  if (symmetry !== "mirror" && symmetry !== "rotate")
    return fail("symmetry: mirror or rotate");
  const { width, height } = map;
  const image = (t: Tile): Tile =>
    symmetry === "mirror"
      ? { x: width - 1 - t.x, y: t.y }
      : { x: width - 1 - t.x, y: height - 1 - t.y };
  const key = (t: Tile) => t.y * width + t.x;
  const transform = { image, key };
  checkTerrain(map, transform);
  for (const [label, list] of [
    ["flag", map.flags],
    ["camp", map.camps],
  ] as const) {
    const keys = new Set(list.map(key));
    for (const t of list)
      if (!keys.has(key(image(t))))
        fail(`symmetry: the ${label} at ${where(t)} has no image`);
  }
  checkSites(map, transform);
  checkLaneSymmetry(map, symmetry, image, key);
}
