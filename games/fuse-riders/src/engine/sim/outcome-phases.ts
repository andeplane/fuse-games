import { phases } from "./phase.js";
import { commitMovement } from "./phases/commit-movement.js";
import { commitDeaths } from "./phases/commit-deaths.js";
import { launchWeapons } from "./phases/launch-weapons.js";
import { fireGuns } from "./phases/fire-guns.js";
import { resolveInstantHits } from "./phases/resolve-instant-hits.js";
import { observeDodges } from "./phases/observe-dodges.js";
import { recordFacts } from "./phases/record-facts.js";
import { resolveRound } from "./phases/resolve-round.js";

export const outcome = phases("playing", {
  commitMovement,
  commitSweepDeaths: commitDeaths,
  launchWeapons,
  fireGuns,
  resolveInstantHits,
  commitInstantDeaths: commitDeaths,
  observeDodges,
  recordFacts,
  resolveRound,
});
