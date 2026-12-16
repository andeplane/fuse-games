/**
 * What a player can ask for, and whether they may. A command arrives as untrusted data: `parseCommand` reads its
 * shape, `commandProblem` checks it against the state, and neither ever throws. A command that fails either is
 * rejected with the reason as a sentence.
 *
 * `commandProblem` reads a `CommandContext`, which a world and a player's view can both supply, so the engine and
 * an agent masking its actions (`legal.ts`) run the same check.
 */
import {
  canAfford,
  asteroidCost,
  pendingLevel,
  researchCost,
  shipCost,
  shipTotal,
  structureCopies,
  structureCost,
} from "./economy.js";
import { arrangementProblem } from "./formation.js";
import { isWhole } from "./guards.js";
import { PERCENT } from "./math.js";
import type { Rules } from "./rules.js";
import {
  NONE,
  RESOURCE_IDS,
  SHIP_CLASSES,
  type DeepReadonly,
  type Fleet,
  type Planet,
  type PlanetKind,
  type Resources,
  type Team,
} from "./world.js";

import type { Command } from "./command-input.js";
export {
  parseCommand,
  type Command,
  type CommandType,
  type ParsedCommand,
  type Submission,
  type UntrustedSubmission,
} from "./command-input.js";
type Order<T extends Command["type"]> = Extract<Command, { type: T }>;

/** What a command is checked against: the sender's planet and team, and what they can see of fleets and planets. */
export interface CommandContext {
  readonly ended: boolean;
  readonly planet: DeepReadonly<Planet>;
  /** The sender's team, or undefined for a neutral planet. */
  readonly team: DeepReadonly<Team> | undefined;
  /** Every fleet the sender can see; theirs are the ones they own. */
  readonly fleets: readonly DeepReadonly<Fleet>[];
  /** Every planet by id, as far as everybody knows it. */
  readonly planets: readonly {
    readonly id: number;
    readonly team: number;
    readonly kind: PlanetKind;
    readonly score: number;
  }[];
}

const whole = isWhole;

const NOT_ENOUGH = "not enough resources";
const NO_TEAM = "a neutral planet has no team";
const NOT_COMMANDER = "only the team's commander can do that";
const BAD_AMOUNTS = "amounts must be whole numbers of 0 or more";

/** Why a set of amounts cannot be moved out of `source`, or undefined when it can. */
function transferProblem(
  moved: Readonly<Partial<Resources>>,
  source: Readonly<Resources>,
  short: string,
): string | undefined {
  let total = 0;
  for (const resource of RESOURCE_IDS) {
    const amount = moved[resource] ?? 0;
    if (!whole(amount) || amount < 0) return BAD_AMOUNTS;
    if (amount > source[resource]) return short;
    total += amount;
  }
  return total > 0 ? undefined : "there is nothing to transfer";
}

function initiateAsteroidProblem(
  planet: CommandContext["planet"],
  command: Order<"initiateAsteroid">,
  rules: Rules,
) {
  const owned = planet.asteroids[command.resource];
  if (owned >= rules.asteroid.maxPerResource)
    return `the planet already mines the most ${command.resource} asteroids it can`;
  return canAfford(planet.resources, asteroidCost(owned, rules))
    ? undefined
    : NOT_ENOUGH;
}
function buildStructureProblem(
  planet: CommandContext["planet"],
  command: Order<"buildStructure">,
  rules: Rules,
) {
  if (planet.construction.length >= rules.construction.slots)
    return "the construction queue is full";
  if (
    structureCopies(planet, command.structure) >=
    rules.structures[command.structure].maxCount
  )
    return "no more of that structure can be built";
  return canAfford(
    planet.resources,
    structureCost(planet, command.structure, rules),
  )
    ? undefined
    : NOT_ENOUGH;
}
function startResearchProblem(
  planet: CommandContext["planet"],
  command: Order<"startResearch">,
  rules: Rules,
) {
  if (planet.structures[rules.research.structure] < 1)
    return `research needs a ${rules.research.structure}`;
  if (planet.researchQueue.length >= rules.research.slots)
    return "the research queue is full";
  if (
    pendingLevel(planet, command.branch) >=
    rules.research.branches[command.branch].maxLevel
  )
    return "that branch is at its highest level";
  return canAfford(
    planet.resources,
    researchCost(planet, command.branch, rules),
  )
    ? undefined
    : NOT_ENOUGH;
}
function produceShipsProblem(
  planet: CommandContext["planet"],
  command: Order<"produceShips">,
  rules: Rules,
) {
  if (!whole(command.count) || command.count < 1)
    return "count must be a whole number of at least 1";
  if (command.count > rules.production.maxBatch)
    return `an order holds at most ${rules.production.maxBatch} ships`;
  if (planet.structures[rules.production.structure] < 1)
    return `ship production needs a ${rules.production.structure}`;
  const hulls = rules.ships[command.shipClass].hulls;
  if (planet.research.hulls < hulls)
    return `that class needs hulls research level ${hulls}`;
  if (planet.production.length >= rules.production.maxOrders)
    return "the production queue is full";
  return canAfford(
    planet.resources,
    shipCost(command.shipClass, command.count, rules),
  )
    ? undefined
    : NOT_ENOUGH;
}
function fleetComposition(
  planet: CommandContext["planet"],
  command: Order<"launchFleet">,
  rules: Rules,
  observing: boolean,
) {
  for (const shipClass of SHIP_CLASSES) {
    const count = command.ships[shipClass] ?? 0;
    if (!whole(count) || count < 0)
      return "ship counts must be whole numbers of 0 or more";
    if (count > planet.ships[shipClass]) return "not enough ships at home";
    if (count > 0 && rules.ships[shipClass].probe !== observing)
      return observing
        ? "only probes fly an observing mission"
        : "probes fly observing missions only";
  }
  if (shipTotal(command.ships) < 1) return "a fleet needs at least one ship";
  return undefined;
}
function attackProblem(
  planet: CommandContext["planet"],
  target: CommandContext["planets"][number],
  teammate: boolean,
  rules: Rules,
) {
  if (teammate) return "a fleet cannot attack a teammate";
  // The bash limit: a planet may not farm a player much smaller than itself.
  if (
    target.kind === "seat" &&
    target.score * PERCENT < planet.score * rules.capture.bashLimitPercent
  )
    return "the target is too small for this planet to attack";
  return undefined;
}
function launchProblem(
  context: CommandContext,
  planet: CommandContext["planet"],
  command: Order<"launchFleet">,
  rules: Rules,
) {
  const target = whole(command.target)
    ? context.planets[command.target]
    : undefined;
  if (!target) return "unknown target planet";
  if (target.id === planet.id) return "a fleet cannot target its own planet";
  const teammate = planet.team !== NONE && target.team === planet.team;
  const observing =
    command.mission === "observe" || command.mission === "orbit";
  if (command.mission === "defend" && !teammate)
    return "a fleet can only defend a teammate";
  if (observing && teammate)
    return "there is nothing to observe on a teammate's planet";
  if (command.mission === "attack") {
    const issue = attackProblem(planet, target, teammate, rules);
    if (issue) return issue;
  }
  const issue = fleetComposition(planet, command, rules, observing);
  if (issue) return issue;
  return context.fleets.filter((fleet) => fleet.owner === planet.id).length >=
    rules.fleet.maxFleets
    ? "the planet already has the most fleets it can send"
    : undefined;
}
function recallProblem(
  context: CommandContext,
  planet: CommandContext["planet"],
  command: Order<"recallFleet">,
) {
  const fleet = context.fleets.find(
    (candidate) =>
      candidate.id === command.fleet && candidate.owner === planet.id,
  );
  if (!fleet) return "unknown fleet";
  return fleet.phase === "returning"
    ? "the fleet is already on its way home"
    : undefined;
}
function formationProblem(
  context: CommandContext,
  planet: CommandContext["planet"],
  command: Order<"setFormation">,
  rules: Rules,
) {
  if (
    command.fleet !== NONE &&
    !context.fleets.some(
      (candidate) =>
        candidate.id === command.fleet && candidate.owner === planet.id,
    )
  )
    return "unknown fleet";
  return arrangementProblem(command.arrangement, rules);
}
function shelterProblem(
  planet: CommandContext["planet"],
  command: Order<"setShelter">,
) {
  if (command.sheltered === planet.sheltered)
    return command.sheltered
      ? "the home fleet is already sheltered"
      : "the home fleet is not sheltered";
  return undefined;
}
function teamProblem(
  team: CommandContext["team"],
  planet: CommandContext["planet"],
  command: Order<
    "voteCommander" | "setTax" | "grant" | "setDefencePriority" | "donate"
  >,
  rules: Rules,
) {
  if (!team) return NO_TEAM;
  if (command.type === "voteCommander") {
    return team.members.includes(command.candidate)
      ? undefined
      : "the candidate is not on the team";
  }
  if (command.type === "donate")
    return transferProblem(command.resources, planet.resources, NOT_ENOUGH);
  if (team.commander !== planet.id) return NOT_COMMANDER;
  switch (command.type) {
    case "setTax":
      return whole(command.percent) &&
        command.percent >= 0 &&
        command.percent <= rules.team.maxTaxPercent
        ? undefined
        : `tax must be a whole percentage from 0 to ${rules.team.maxTaxPercent}`;
    case "grant":
      if (!team.members.includes(command.to))
        return "the recipient is not on the team";
      return transferProblem(
        command.resources,
        team.fund,
        "the fund does not hold that much",
      );
    case "setDefencePriority":
      return command.planet === NONE || team.members.includes(command.planet)
        ? undefined
        : "the planet is not on the team";
  }
}
/** Why the player may not do this now, as a sentence, or undefined when they may. */
export function commandProblem(
  context: CommandContext,
  command: Command,
  rules: Rules,
): string | undefined {
  if (context.ended) return "the match has ended";
  const { planet, team } = context;
  switch (command.type) {
    case "initiateAsteroid":
      return initiateAsteroidProblem(planet, command, rules);
    case "buildStructure":
      return buildStructureProblem(planet, command, rules);
    case "startResearch":
      return startResearchProblem(planet, command, rules);
    case "produceShips":
      return produceShipsProblem(planet, command, rules);
    case "launchFleet":
      return launchProblem(context, planet, command, rules);
    case "recallFleet":
      return recallProblem(context, planet, command);
    case "setFormation":
      return formationProblem(context, planet, command, rules);
    case "setShelter":
      return shelterProblem(planet, command);
    case "voteCommander":
    case "setTax":
    case "grant":
    case "setDefencePriority":
    case "donate":
      return teamProblem(team, planet, command, rules);
  }
}
