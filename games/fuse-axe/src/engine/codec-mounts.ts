import { BEAST_COOL, BEAST_WALK, MOUNT_KINDS } from "./tuning.js";
import { JUMP_VZ } from "./coordinates.js";
import {
  DRAKE_ONLY,
  MOUNT_STATES,
  RIDDEN,
  type Enemy,
  type Hero,
  type Mount,
  type World,
} from "./world.js";
import {
  record,
  oneOf,
  ID,
  COUNT,
  X,
  Y,
  Z,
  SPEED,
  FACING,
  GOAL_X,
} from "./codec-fields.js";

/**
 * A beast stands on the floor, but in a hop or coming down from one its rider was thrown out of (`flee`), and strikes
 * only with its own kind's blow (a clawbeak's tail; a drake's breath, and the captain's spear from its saddle).
 */
export const mount = record<Mount>(
  {
    id: ID,
    kind: oneOf(MOUNT_KINDS),
    x: X,
    y: Y,
    z: Z,
    vx: SPEED,
    vy: SPEED,
    vz: SPEED,
    facing: FACING,
    state: oneOf(MOUNT_STATES),
    timer: COUNT,
    rider: COUNT,
    goal: GOAL_X,
    coolUntil: COUNT,
  },
  (value) =>
    ((value.z === 0 && value.vz === 0) ||
      value.state === "hop" ||
      value.state === "flee") &&
    (value.kind === "drake"
      ? value.state !== "sweep"
      : !DRAKE_ONLY.includes(value.state)),
);

function riderAligned(rider: Hero | Enemy, each: Mount) {
  return (
    rider.x === each.x &&
    rider.y === each.y &&
    rider.z === each.z &&
    rider.facing === each.facing &&
    rider.vx === 0 &&
    rider.vz === 0 &&
    (!("vy" in rider) || rider.vy === 0)
  );
}
function validRider(
  each: Mount,
  rider: Hero | Enemy | undefined,
  hero: boolean,
) {
  if (!rider) return each.rider === 0 && !RIDDEN.includes(each.state);
  return (
    riderAligned(rider, each) &&
    RIDDEN.includes(each.state) &&
    (each.state !== "hop" || hero) &&
    (each.state !== "enter" || !hero) &&
    (each.state !== "lance" || rider.kind === "captain")
  );
}
/**
 * The beasts and their riders, both ways: every hero or enemy in `ride` rides exactly one beast and every other none,
 * and a rider stands where its beast does, at its height, facing its way, with no speed of its own. A beast with a
 * rider is in a ridden state (only a hero's hops, only an enemy's walks in, only the captain's thrusts from the
 * saddle) and one without is not; only a hero's walks of its own (`vx`, `vy`, no faster than the beast's walk) and
 * none rises faster than a hop leaves the floor (`vz`); none strikes again later than one resting now would.
 */
export function mountsKept(value: World): boolean {
  const riders = new Map<number, Hero | Enemy>();
  for (const each of [...value.heroes, ...value.enemies])
    if (each.state === "ride") riders.set(each.id, each);
  const heroIds = new Set(value.heroes.map((each) => each.id)),
    ridden = value.mounts.flatMap((each) => (each.rider ? [each.rider] : []));
  return (
    value.mounts.every((each) => {
      const rider = riders.get(each.rider),
        hero = heroIds.has(each.rider);
      return (
        validRider(each, rider, hero) &&
        (hero
          ? Math.abs(each.vx) <= BEAST_WALK.x &&
            Math.abs(each.vy) <= BEAST_WALK.y
          : each.vx === 0 && each.vy === 0) &&
        each.vz <= JUMP_VZ &&
        each.coolUntil <= value.step + BEAST_COOL
      );
    }) &&
    new Set(ridden).size === ridden.length &&
    ridden.length === riders.size
  );
}
