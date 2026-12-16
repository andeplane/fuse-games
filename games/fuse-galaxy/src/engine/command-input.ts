import type { Arrangement } from "./formation.js";
import { isRecord, oneOf } from "./guards.js";
import {
  BRANCH_IDS,
  MISSIONS,
  RESOURCE_IDS,
  SHIP_CLASSES,
  STRUCTURE_IDS,
  type BranchId,
  type Mission,
  type ResourceId,
  type Resources,
  type ShipClass,
  type ShipCounts,
  type StructureId,
} from "./world.js";

export type Command =
  /** Start mining one more asteroid of a resource. */
  | { readonly type: "initiateAsteroid"; readonly resource: ResourceId }
  | { readonly type: "buildStructure"; readonly structure: StructureId }
  /** Research a branch's next level. */
  | { readonly type: "startResearch"; readonly branch: BranchId }
  | {
      readonly type: "produceShips";
      readonly shipClass: ShipClass;
      readonly count: number;
    }
  | {
      readonly type: "launchFleet";
      readonly mission: Mission;
      readonly target: number;
      /** How many of each class to send; a class left out sends none. */
      readonly ships: Readonly<Partial<ShipCounts>>;
    }
  /** Bring a fleet home. Leaving a battle costs ships (`Rules.combat.retreatLossPercent`). */
  | { readonly type: "recallFleet"; readonly fleet: number }
  /** Draw up a fleet, or the home fleet (`fleet: NONE`), by a named formation or a cell for each class moved. */
  | {
      readonly type: "setFormation";
      readonly fleet: number;
      readonly arrangement: Arrangement;
    }
  /** Shelter the home fleet, so it takes no part in a battle at the planet, or bring it back out. */
  | { readonly type: "setShelter"; readonly sheltered: boolean }
  | { readonly type: "voteCommander"; readonly candidate: number }
  /** Commander only. */
  | { readonly type: "setTax"; readonly percent: number }
  /** Commander only: pay a member out of the team's fund. */
  | {
      readonly type: "grant";
      readonly to: number;
      readonly resources: Readonly<Partial<Resources>>;
    }
  /** Commander only: flag a member's planet for defence, or `NONE` to clear the flag. */
  | { readonly type: "setDefencePriority"; readonly planet: number }
  /** Give resources to the team's fund. */
  | {
      readonly type: "donate";
      readonly resources: Readonly<Partial<Resources>>;
    };

export type CommandType = Command["type"];

/** A command with the player who sent it. */
export interface Submission {
  readonly player: number;
  readonly command: Command;
}

/** A submission as the engine is meant to receive it: the command has not been read yet. */
export interface UntrustedSubmission {
  readonly player: number;
  readonly command: unknown;
}

export type ParsedCommand =
  | { readonly ok: true; readonly command: Command }
  | { readonly ok: false; readonly type: string; readonly reason: string };

const MALFORMED = "malformed";

/**
 * A number as a command may carry one: finite, and with negative zero read as zero. A command log is replayed after a
 * trip through JSON, which turns NaN and the infinities into null and negative zero into zero, so the engine reads
 * a command the way JSON would have left it and the replay matches the match.
 */
const numberOf = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value + 0 : undefined;

/**
 * A record of amounts by key, with every key known and every amount a number; undefined otherwise. An amount of
 * `undefined` is one that was left out, as it is once JSON has dropped it.
 */
function amounts<K extends string>(
  value: unknown,
  keys: readonly K[],
): Partial<Record<K, number>> | undefined {
  if (!isRecord(value)) return undefined;
  const read: Partial<Record<K, number>> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (raw === undefined) continue;
    const amount = numberOf(raw);
    if (!oneOf(keys, key) || amount === undefined) return undefined;
    read[key] = amount;
  }
  return read;
}

type Reader = (
  value: Readonly<Record<string, unknown>>,
  bad: (field: string) => ParsedCommand,
) => ParsedCommand;

const readers = {
  initiateAsteroid(value, bad) {
    const type = "initiateAsteroid" as const;
    return oneOf(RESOURCE_IDS, value.resource)
      ? { ok: true, command: { type, resource: value.resource } }
      : bad("resource");
  },
  buildStructure(value, bad) {
    const type = "buildStructure" as const;
    return oneOf(STRUCTURE_IDS, value.structure)
      ? { ok: true, command: { type, structure: value.structure } }
      : bad("structure");
  },
  startResearch(value, bad) {
    const type = "startResearch" as const;
    return oneOf(BRANCH_IDS, value.branch)
      ? { ok: true, command: { type, branch: value.branch } }
      : bad("branch");
  },
  produceShips(value, bad) {
    const type = "produceShips" as const;
    if (!oneOf(SHIP_CLASSES, value.shipClass)) return bad("shipClass");
    const count = numberOf(value.count);
    if (count === undefined) return bad("count");
    return {
      ok: true,
      command: { type, shipClass: value.shipClass, count },
    };
  },
  launchFleet(value, bad) {
    const type = "launchFleet" as const;
    if (!oneOf(MISSIONS, value.mission)) return bad("mission");
    const target = numberOf(value.target);
    if (target === undefined) return bad("target");
    const ships = amounts(value.ships, SHIP_CLASSES);
    if (!ships) return bad("ships");
    return {
      ok: true,
      command: { type, mission: value.mission, target, ships },
    };
  },
  recallFleet(value, bad) {
    const type = "recallFleet" as const;
    const fleet = numberOf(value.fleet);
    return fleet === undefined
      ? bad("fleet")
      : { ok: true, command: { type, fleet } };
  },
  setFormation(value, bad) {
    const type = "setFormation" as const;
    const fleet = numberOf(value.fleet);
    if (fleet === undefined) return bad("fleet");
    const arrangement =
      typeof value.arrangement === "string"
        ? value.arrangement
        : amounts(value.arrangement, SHIP_CLASSES);
    return arrangement === undefined
      ? bad("arrangement")
      : { ok: true, command: { type, fleet, arrangement } };
  },
  setShelter(value, bad) {
    const type = "setShelter" as const;
    return typeof value.sheltered === "boolean"
      ? { ok: true, command: { type, sheltered: value.sheltered } }
      : bad("sheltered");
  },
  voteCommander(value, bad) {
    const type = "voteCommander" as const;
    const candidate = numberOf(value.candidate);
    return candidate === undefined
      ? bad("candidate")
      : { ok: true, command: { type, candidate } };
  },
  setTax(value, bad) {
    const type = "setTax" as const;
    const percent = numberOf(value.percent);
    return percent === undefined
      ? bad("percent")
      : { ok: true, command: { type, percent } };
  },
  grant(value, bad) {
    const type = "grant" as const;
    const to = numberOf(value.to);
    if (to === undefined) return bad("to");
    const resources = amounts(value.resources, RESOURCE_IDS);
    if (!resources) return bad("resources");
    return { ok: true, command: { type, to, resources } };
  },
  setDefencePriority(value, bad) {
    const type = "setDefencePriority" as const;
    const planet = numberOf(value.planet);
    return planet === undefined
      ? bad("planet")
      : { ok: true, command: { type, planet } };
  },
  donate(value, bad) {
    const type = "donate" as const;
    const resources = amounts(value.resources, RESOURCE_IDS);
    if (!resources) return bad("resources");
    return { ok: true, command: { type, resources } };
  },
} satisfies Record<CommandType, Reader>;

function knownCommand(type: string): type is CommandType {
  return typeof type === "string" && Object.hasOwn(readers, type);
}

/** Reads a command's shape: its type, and that each field is there with the right kind of value. */
export function parseCommand(value: unknown): ParsedCommand {
  if (!isRecord(value) || typeof value.type !== "string")
    return { ok: false, type: MALFORMED, reason: "the command is malformed" };
  const type = value.type;
  const bad = (field: string): ParsedCommand => ({
    ok: false,
    type,
    reason: `the command's ${field} is missing or malformed`,
  });
  return knownCommand(type)
    ? readers[type](value, bad)
    : { ok: false, type: MALFORMED, reason: "unknown command type" };
}
