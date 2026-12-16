import {
  GOLD,
  ICE,
  TEAMS,
  WHITE,
} from "../../../games/killer-fuse/art/assets.ts";
import {
  alpha,
  img,
  put,
  recolour,
  rgbAt,
  type Img,
} from "../../../games/killer-fuse/art/pixel.ts";
import {
  carrySpot,
  UNIT_SPECS,
  unitFrame,
  type UnitSpec,
} from "../../../games/killer-fuse/art/arcade.ts";
import { PLAYING, GREEN, same, toRamp } from "./colors.js";
import { outlined, emit } from "./sheets.js";

/** A unit as a flat white shape with a pale rim: the flash frame of invulnerability and of a hit. */
const flash = (cell: Img): Img =>
  outlined(
    recolour(cell, () => WHITE),
    ICE,
  );

function rimmed(cell: Img, i: number, bodies: Img[] | undefined) {
  const out = outlined(cell);
  const body = bodies?.[i % bodies.length];
  if (!body) return out;
  for (let y = 0; y < cell.h; y++)
    for (let x = 0; x < cell.w; x++) {
      if (alpha(cell, x, y) || !alpha(out, x, y)) continue;
      const touches = [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ].some(
        ([nx, ny]) =>
          alpha(body, nx ?? -1, ny ?? -1) > 0 &&
          !GOLD.some((g) => same(g, rgbAt(body, nx ?? -1, ny ?? -1))),
      );
      if (touches) put(out, x, y, GOLD[2]);
    }
  return out;
}
/** Writes one form of a unit for both teams, and its flash sheet. */
const emitUnit = (
  form: string,
  cells: Img[],
  names: readonly string[],
  animations: unknown,
  extra: Record<string, unknown> = {},
  /** Rows of the cell under the feet (room for a wing on its down-stroke). */
  below = 0,
  /** The speed forms' bodies, one per cell: the outline is gold around these and dark around everything else. */
  bodies?: Img[],
) => {
  const first = cells[0] ?? img(1, 1);
  const anchor: [number, number] = [
    Math.floor(first.w / 2),
    first.h - 1 - below,
  ];
  const columns = Math.min(names.length, extra.carry ? names.length / 2 : 10);
  for (const team of PLAYING)
    emit(
      `${form}-${team}`,
      `units/${form}-${team}.png`,
      cells.map((cell, i) => rimmed(toRamp(cell, TEAMS[team]), i, bodies)),
      names,
      anchor,
      { animations, flash: `${form}-flash`, ...extra },
      columns,
    );
  emit(
    `${form}-flash`,
    `units/${form}-flash.png`,
    cells.map(flash),
    names,
    anchor,
    {
      note: "The same frames as a flat white shape, for both teams: see `invulnerable` at the top of the manifest.",
    },
    columns,
  );
};

export const buildUnits = () => {
  // Drawn in the stand-in green and recoloured per team, like the generated art.
  const cellsOf = (spec: UnitSpec, speed: boolean, bare = false) =>
    spec.frames.map((pose) => unitFrame(spec, pose, GREEN, speed, bare));
  const namesOf = (spec: UnitSpec) => spec.frames.map((pose) => pose.name);
  for (const speed of [false, true]) {
    const worker = UNIT_SPECS.worker;
    emitUnit(
      speed ? "speed-worker" : "worker",
      cellsOf(worker, speed),
      namesOf(worker),
      worker.animations,
      {
        // Top-left corner of the 5 by 5 carried berry in each frame, for drawing it separately.
        carry: worker.frames
          .slice(0, worker.frames.length / 2)
          .map(() => carrySpot()),
        note: "Frames named <frame>Carry are the same poses with a berry on the back; the sprite is no taller for it.",
      },
      0,
      speed ? cellsOf(worker, speed, true) : undefined,
    );
    const warrior = UNIT_SPECS.warrior;
    emitUnit(
      speed ? "speed-warrior" : "warrior",
      cellsOf(warrior, speed),
      namesOf(warrior),
      warrior.animations,
      {
        note: "Feet on the anchor. Warriors do not dive: there is no `dive` frame. Standing and walking, the sword points diagonally up and forward; flying, straight forward. `attack` is a lunge: the body 2 pixels forward, the sword level at arm's length with its tip 14 pixels ahead of the anchor and 4 above it. The cell is 31 wide (it was 19) to hold that; every other frame is unchanged about the anchor.",
      },
      0,
      speed ? cellsOf(warrior, speed, true) : undefined,
    );
  }
  const queen = UNIT_SPECS.queen;
  emitUnit(
    "queen",
    cellsOf(queen, false),
    namesOf(queen),
    queen.animations,
    {
      note: "Feet on the anchor. The rows under it are only used by `dive`: a column 7 wide, wings folded up the back, the sword straight down with its tip 4 pixels under the feet. `attack` is a level dash: the body 17 by 4 centred on the anchor's column, its rows 7 to 10 above the anchor, wings streaming over the back, the sword straight ahead in the body's third row with its tip 15 pixels ahead of the anchor. The cell is 33 wide (it was 23) to hold that; every other frame is unchanged about the anchor.",
    },
    queen.below,
  );
};
