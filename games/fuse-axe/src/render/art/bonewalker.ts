import { BONE_SWORD } from "../../engine/view-kit.js";
import {
  BACK,
  between,
  figure,
  offset,
  turned,
  type Local,
} from "../pixel/kit.js";
import { rampSwap } from "../pixel/palette.js";
import type { Painting, Point, ShapeOptions } from "../pixel/rig.js";
import { Rig } from "../pixel/rig.js";
import type { Sprite } from "../pixel/sprite.js";
import {
  ANCHOR,
  SIZE,
  lean,
  BONEWALKER_POSES,
  type Bone,
  type BoneFrame,
  type Skeleton,
} from "./bonewalker-poses.js";

/** How a figure is drawn: the knight's armour and cape, and its sword's blade, width and reach. */
interface Look {
  readonly knight: boolean;
  readonly blade: number;
  readonly width: number;
  readonly reach: number;
}
const WALKER: Look = { knight: false, blade: 13, width: 2.4, reach: BONE_SWORD[0] }; // prettier-ignore
const KNIGHT: Look = { knight: true, blade: 19, width: 3.2, reach: BONE_SWORD[2] }; // prettier-ignore

/** Bone, and the knight's dull steel. */
const [BONE, PLATE] = ["b", "w"];
/** A long bone, `r` thick, knobbed at both ends. */
function long(rig: Rig, [a, b]: Bone, r: number, o: ShapeOptions = {}) {
  const part = { ...o, group: rig.newGroup() };
  rig.capsule(a, b, r, r * 0.8, BONE, part);
  rig.ellipse(a, r * 1.4, r * 1.4, BONE, part);
  rig.ellipse(b, r * 1.25, r * 1.25, BONE, part);
}
/** A hand's knuckles, and the tips of its three fingers: 3 px on from them, spread to either side of the way it points. */
export function clawOf([wrist, tips]: Bone): {
  readonly knuckles: Point;
  readonly fingers: readonly Point[];
} {
  // `lean` is a line's angle clockwise from a straight drop, `turned` wants it clockwise from east: a quarter turn on.
  const angle = lean(wrist, tips) + 90;
  const knuckles = between(wrist, tips, 0.25);
  const fingers = [-45, 0, 45].map((fan) =>
    turned(knuckles, angle + fan)(3, 0),
  );
  return { knuckles, fingers };
}
/** A bony hand from the wrist: the knuckles and three long fingers spread toward the tips. */
function claw(rig: Rig, bone: Bone, o: ShapeOptions = {}) {
  const part = { ...o, group: rig.newGroup() };
  const { knuckles, fingers } = clawOf(bone);
  rig.ellipse(knuckles, 1.5, 1.5, BONE, part);
  for (const tip of fingers) rig.capsule(knuckles, tip, 0.75, 0.6, BONE, part);
}

/** The loincloth's front and back flaps in tatters round the hips, forward and down in the pelvis's axes. */
// prettier-ignore
const RAG: readonly Point[] = [[-3.8, -1.4], [4.2, -1.4], [4.4, 1.5], [4, 7.4], [3, 5.2], [2, 8], [1.2, 2.4],
  [0, 1.2], [-1.2, 4.2], [-2.2, 2], [-3.2, 4.6], [-4.4, 1.2]];
/** The knight's cape hanging from the shoulders behind, in tatters, forward and down in the chest's axes. */
// prettier-ignore
const CAPE: readonly Point[] = [[-1, -5.5], [-4.5, -4.5], [-7, 5], [-8.5, 15], [-9, 23], [-7.4, 20], [-6.4, 24.5],
  [-4.6, 20.5], [-3.4, 23], [-2.2, 17], [-0.5, 8]];
/** Each rib's height down the chest and how far forward it curves. */
const RIBS = [[-2.4, 3.8], [0.1, 3.9], [2.6, 3.4], [5, 2.4]] as const; // prettier-ignore

/** The ribcage round the chest: the spine down its back, the collarbone, four ribs curving down to the breastbone. */
function ribs(rig: Rig, chest: Local) {
  const cage = { group: "ribs" };
  rig.capsule(chest(-2.6, -5.2), chest(-2.2, 5.8), 1.1, 1, BONE, cage);
  rig.capsule(chest(-2.6, -4.8), chest(3.4, -4.6), 0.9, 0.9, BONE, cage);
  for (const [down, front] of RIBS)
    rig.capsule(chest(-2.4, down - 0.6), chest(front, down + 0.9), 0.8, 0.7, BONE, cage); // prettier-ignore
  rig.capsule(chest(3.4, -4.4), chest(3.6, 0.4), 0.8, 0.7, BONE, cage);
}

/** A sword gripped at `hilt` pointing `degrees` clockwise from right: a notched blade on a rusted guard. */
function sword(rig: Rig, hilt: Point, degrees: number, look: Look) {
  const along = turned(hilt, degrees);
  const [iron, grip] = look.knight ? ["i", "l"] : ["l", "i"];
  rig.capsule(along(-3, 0), along(1.8, 0), 0.9, 0.9, grip);
  rig.ellipse(along(-3.4, 0), 1.2, 1.2, iron);
  const steel = look.knight ? "m" : "w";
  rig.blade(along(2.4, 0), along(2.4 + look.blade, 0), look.width, steel, { tip: 3.5 }); // prettier-ignore
  const guard = look.width + 0.6;
  rig.capsule(along(2.2, -guard), along(2.2, guard), 0.9, 0.9, iron);
}

/** The slash's motion arc about the near shoulder, its front on the very column `reach` in front of the feet. */
function slashOf({ bones }: Skeleton, reach: number) {
  const [cx, sy] = bones.nearUpper[0];
  const outer = ANCHOR[0] + reach + 0.9 - cx;
  const center: Point = [cx, Math.floor(sy) + 0.5];
  return { center, inner: outer - 7, outer, from: -120, to: 40 };
}

export function paintBonewalker(frame: BoneFrame, look = WALKER): Sprite {
  const { body } = frame;
  const { bones } = body;
  const rig = new Rig(...SIZE);
  if (frame.slash) rig.smear(slashOf(body, look.reach));
  const spine = lean(...bones.spine);
  const chest = turned(bones.spine[0], spine);
  const hips = turned(body.pelvis, body.hips);
  const head = turned(body.skull, body.tilt);
  const local = (at: Local, shape: readonly Point[]) => shape.map(([f, d]) => at(f, d)); // prettier-ignore
  if (look.knight) rig.poly(local(chest, CAPE), "a", { bevel: 1.5, bias: -0.15 }); // prettier-ignore
  long(rig, bones.farUpper, 1, BACK);
  long(rig, bones.farFore, 0.85, BACK);
  claw(rig, bones.farHand, BACK);
  long(rig, bones.farThigh, 1.25, BACK);
  long(rig, bones.farShin, 1.05, BACK);
  rig.capsule(...bones.farFoot, 1.1, 0.9, BONE, BACK);
  // The spine on down to the pelvis, the ribcage, and the knight's breastplate over it.
  rig.capsule(chest(-2.2, 5), hips(-1, -1.5), 1, 0.9, BONE);
  rig.capsule(hips(-2.4, 0), hips(2.4, 0.3), 1.9, 1.5, BONE, { group: "pelvis" }); // prettier-ignore
  ribs(rig, chest);
  if (look.knight) {
    rig.capsule(chest(0.2, -2), chest(0.8, 1.4), 4.6, 3.8, PLATE);
    rig.capsule(chest(-0.4, 5.6), chest(2, 5.8), 2.2, 2, PLATE);
  }
  long(rig, bones.nearThigh, 1.25);
  long(rig, bones.nearShin, 1.05);
  rig.capsule(...bones.nearFoot, 1.1, 0.9, BONE);
  rig.poly(local(hips, RAG), "a", { bevel: 1.4 });
  rig.capsule(hips(-4.4, -1.2), hips(4.6, -1.2), 1, 1, "l", { edge: "none" });
  // The neck's bones; the skull, its cranium, cheekbone and jaw; and the knight's rusted helm with its brim and crest.
  rig.capsule(head(-0.8, 4), head(-1, 7), 1, 1, BONE, { bias: -0.1 });
  const skull = { group: "skull" };
  rig.ellipse(head(-0.2, -0.8), 3.9, 3.6, BONE, skull);
  rig.capsule(head(1.4, 1.2), head(2.6, 1.5), 2.4, 2.2, BONE, skull);
  const jaw = body.jaw;
  rig.capsule(head(0.6, 3.5 + jaw), head(3.4, 3.3 + jaw), 1.2, 1.1, BONE, { bias: -0.05 }); // prettier-ignore
  if (look.knight) {
    const helm = { group: "helm" };
    rig.ellipse(head(-0.6, -3.2), 4.5, 3, PLATE, helm);
    rig.capsule(head(-4, -1), head(-4.2, 2.6), 1.5, 1.1, PLATE, helm);
    rig.capsule(head(1.5, -6.2), head(-3.5, -5.6), 0.8, 0.8, PLATE, helm);
    rig.capsule(head(-5, -1.3), head(4.6, -1.5), 0.9, 0.9, PLATE, { ...helm, edge: "none" }); // prettier-ignore
  }
  sword(rig, body.hilt, body.blade, look);
  long(rig, bones.nearUpper, 1);
  long(rig, bones.nearFore, 0.85);
  claw(rig, bones.nearHand);
  const pad = turned(offset(bones.nearUpper[0], -0.2, -0.4), spine);
  if (look.knight) rig.capsule(pad(-1.6, 0), pad(1.6, 0), 2.7, 2.3, PLATE);
  const painting = rig.bake();
  const dot = ([x, y]: Point, key: string) =>
    painting.stamp(Math.floor(x), Math.floor(y), [key]);
  // The eye socket, a dark hollow with a glowing point unless it is dim, the nose's hole and the teeth's line.
  for (const [f, d] of [[1.2, -0.4], [2.2, -0.4], [1.2, 0.6]] as const) dot(head(f, d), "k"); // prettier-ignore
  dot(head(2.2, 0.6), frame.dim ? "k" : "J");
  dot(head(3.9, 1.6), "k");
  for (const f of [1.2, 2.2, 3.2]) dot(head(f, 3.2 + jaw / 2), "k");
  // Rust on the blade, and on the knight's helm, breastplate and pauldron.
  const along = turned(body.hilt, body.blade);
  const spots = [0.3, 0.55, 0.8].map((t) => along(2.4 + look.blade * t, (t - 0.5) * look.width)); // prettier-ignore
  if (look.knight) spots.push(head(-1.5, -4), head(1, -4.6), head(-3.6, 0), chest(1.5, -2.5), chest(-1, 1.5), pad(0, -1)); // prettier-ignore
  spots.forEach((spot, i) => dot(spot, i % 2 ? "3" : "8"));
  // Nothing below the floor: what is still in the grave, or a sword's point planted in the earth, is cut off.
  const [w, h] = SIZE;
  painting.stamp(0, ANCHOR[1] + 1, Array<string>(h - ANCHOR[1] - 1).fill(".".repeat(w))); // prettier-ignore
  if (frame.sunk) earth(painting, frame.sunk);
  if (frame.dust) dust(painting);
  return painting.sprite(ANCHOR);
}

/** Earth heaped on the grave's lip either side, and clods flying where the bones break through. */
function earth(painting: Painting, sunk: 1 | 2) {
  const [x, y] = ANCHOR;
  painting.stamp(x - 12, y - 1, ["  969", "9999699"]);
  painting.stamp(x + 5, y - 1, ["    996", "  9699999"]);
  if (sunk === 2)
    painting
      .stamp(x - 8, y - 9, ["9", "", "", " 6"])
      .stamp(x + 6, y - 12, [" 9", "", "9", "", "", "  6"])
      .stamp(x - 4, y - 15, ["9"]);
}
/** Puffs of bone dust over a body falling apart. */
function dust(painting: Painting) {
  const [x, y] = ANCHOR;
  painting
    .stamp(x - 14, y - 10, [" W", "w w"])
    .stamp(x + 9, y - 13, ["w", " W"])
    .stamp(x - 2, y - 17, ["W w"]);
}

/**
 * The tiers on the rags' ramp (the knight's cape too): a bone bonewalker's dusky grave cloth, then the ravagers' rust
 * and violet.
 */
export const BONEWALKER_TIERS = {
  grave: rampSwap("Aa$", "Ii#"),
  rust: rampSwap("Aa$", "Tt%"),
  violet: rampSwap("Aa$", "Qq^"),
};
/** The bonewalker in its rags, and the violet tier's knight, both playing `BONEWALKER_ANIMS`. */
export const BONEWALKER = figure(
  BONEWALKER_POSES,
  (frame) => paintBonewalker(frame),
  BONEWALKER_TIERS,
);
export const BONE_KNIGHT = figure(
  BONEWALKER_POSES,
  (frame) => paintBonewalker(frame, KNIGHT),
  { violet: BONEWALKER_TIERS.violet },
);

export {
  BONEWALKER_ANIMS,
  BONEWALKER_POSES,
  BONE_WALK_STEPS,
  PILE_STILL,
  type BoneFrame,
  type BonewalkerAnim,
  type BonewalkerFrame,
  type Skeleton,
} from "./bonewalker-poses.js";
