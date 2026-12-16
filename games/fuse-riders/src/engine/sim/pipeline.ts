/**
 * The tick, as an ordered list. This file is the one statement of what happens in which order; `step` only walks it.
 * The order is part of the rules: moving a phase changes outcomes, so it needs a `RULES` bump like any other change.
 */
import { phases, type Phase } from "./phase.js";
import { advanceClock } from "./phases/advance-clock.js";
import { expire } from "./phases/expire.js";
import { startPlay } from "./phases/start-play.js";
import { movement } from "./movement-phases.js";
import { contact } from "./contact-phases.js";
import { outcome } from "./outcome-phases.js";

export type { Phase } from "./phase.js";

const always = phases("always", { advanceClock, expire, startPlay });

export const PHASES: readonly Phase[] = [
  always("advanceClock"),
  always("expire"),
  always("startPlay"),
  movement("ageTrails"),
  movement("fitField"),
  movement("moveScenery"),
  movement("spawnPickups"),
  movement("moveRiders"),
  movement("collectPickups"),
  movement("bounceImmuneRiders"),
  contact("moveShells"),
  contact("explodeFuses"),
  contact("hitProjectiles"),
  contact("burnTrails"),
  contact("detectHazards"),
  contact("detectRiderContacts"),
  contact("settleSceneryContacts"),
  contact("resolveDefences"),
  contact("portalTransit"),
  contact("stopAtContact"),
  outcome("commitMovement"),
  outcome("commitSweepDeaths"),
  outcome("launchWeapons"),
  outcome("fireGuns"),
  outcome("resolveInstantHits"),
  outcome("commitInstantDeaths"),
  outcome("observeDodges"),
  outcome("recordFacts"),
  outcome("resolveRound"),
];

/**
 * A phase threw. `step` names the tick and the phase; it changes nothing else about a throw. As before the pipeline,
 * the state it was given is part-way through the tick — the clock has advanced, some phases have written and the rest
 * have not — and the error reaches whoever called `step`. What a driver should do about that is the follow-up to
 * issue #253 C8 (docs/design/engine-pipeline.md).
 */
export class TickFault extends Error {
  constructor(
    /** The tick that was being simulated. */
    readonly tick: number,
    /** The name of the phase that threw, as listed in PHASES. */
    readonly phase: string,
    cause: unknown,
  ) {
    super(
      `tick ${tick} failed in phase ${phase}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
    this.name = "TickFault";
  }
}
