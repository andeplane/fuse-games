import { phases } from "./phase.js";
import { ageTrails } from "./phases/age-trails.js";
import { fitField } from "./phases/fit-field.js";
import { moveScenery } from "./phases/move-scenery.js";
import { spawnPickups } from "./phases/spawn-pickups.js";
import { moveRiders } from "./phases/move-riders.js";
import { collectPickups } from "./phases/collect-pickups.js";
import { bounceImmuneRiders } from "./phases/bounce-immune-riders.js";

export const movement = phases("playing", {
  ageTrails,
  fitField,
  moveScenery,
  spawnPickups,
  moveRiders,
  collectPickups,
  bounceImmuneRiders,
});
