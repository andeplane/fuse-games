import { phases } from "./phase.js";
import { moveShells } from "./phases/move-shells.js";
import { explodeFuses } from "./phases/explode.js";
import { hitProjectiles } from "./phases/hit-projectiles.js";
import { burnTrails } from "./phases/burn-trails.js";
import { detectHazards } from "./phases/detect-hazards.js";
import { detectRiderContacts } from "./phases/detect-rider-contacts.js";
import { settleSceneryContacts } from "./phases/settle-scenery-contacts.js";
import { resolveDefences } from "./phases/resolve-defences.js";
import { portalTransit } from "./phases/portal-transit.js";
import { stopAtContact } from "./phases/stop-at-contact.js";

export const contact = phases("playing", {
  moveShells,
  explodeFuses,
  hitProjectiles,
  burnTrails,
  detectHazards,
  detectRiderContacts,
  settleSceneryContacts,
  resolveDefences,
  portalTransit,
  stopAtContact,
});
