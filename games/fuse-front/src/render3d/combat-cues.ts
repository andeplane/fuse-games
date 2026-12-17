import {
  SUB,
  TILE_PX,
  type CombatEvent,
  type Mark,
  type UnitKind,
} from "../engine/view.js";

const TILE = SUB * TILE_PX;

/** One effect an event starts, in tiles. */
export interface Cue {
  // prettier-ignore
  kind: "tracer" | "shell" | "flame" | "boom" | "shockwave" | "rally" | "ironHide" | "drop" | "levelUp" | "respawn"
    | "snipe" | "cloak" | "mine" | "mineBlast" | "hijack" | "repair" | "turretDrop" | "fortify" | "overclock" | "dash"
    | "flare" | "blitz";
  x: number;
  z: number;
  /** The far end of a shot or beam (DASH's start). */
  x2: number;
  z2: number;
  /** Explosion or spell radius in tiles; a hero's shot is 1.5. */
  size: number;
  team: number;
}

/** What `cuesOf` asks of the scene: who fired, where buildings and heroes stand. */
export interface CueContext {
  kindOf(unit: number): UnitKind | undefined;
  teamOf(mark: Mark): number;
  site(building: number): { x: number; z: number } | undefined;
  heroAt(seat: number): { x: number; z: number; team: number } | undefined;
  /** The centres of a team's standing factories, for OVERCLOCK. */
  factories(team: number): { x: number; z: number }[];
}

type Point = readonly [x: number, z: number];
function makeCue(
  kind: Cue["kind"],
  at: Point,
  size = 1,
  team = -1,
  to: Point = at,
): Cue {
  return { kind, x: at[0], z: at[1], x2: to[0], z2: to[1], size, team };
}
export type TargetSpell = "snipe" | "hijack" | "repair" | "dash";
type Cast = Extract<CombatEvent, { type: "cast" }>;

/** These spells need both the cast and impact positions, even when only the caster moves. */
export function travels(
  kind: Cue["kind"] | Cast["effect"],
): kind is TargetSpell {
  return (
    kind === "snipe" ||
    kind === "hijack" ||
    kind === "repair" ||
    kind === "dash"
  );
}

function centredOnCaster(e: Cast["effect"]) {
  return (
    e === "shockwave" ||
    e === "rally" ||
    e === "ironHide" ||
    e === "cloak" ||
    e === "blitz"
  );
}

function castCues(event: Cast, ctx: CueContext, at: Point): Cue[] {
  // Self spells play on the caster, beams run from the caster to what they touched, the rest play where they land.
  const e = event.effect,
    team = ctx.heroAt(event.seat)?.team ?? -1,
    to = [event.toX / TILE, event.toY / TILE] as const;
  if (e === "overclock")
    return ctx.factories(team).map((f) => makeCue(e, [f.x, f.z], 1, team));
  if (centredOnCaster(e)) return [makeCue(e, at, 3, team)];
  if (travels(e)) return [makeCue(e, at, 1, team, to)];
  if (e === "spotter") return [];
  return [
    makeCue(
      e === "orbitalDrop" ? "drop" : e === "stickyMine" ? "mine" : e,
      to,
      3,
      team,
    ),
  ];
}

function shotCue(
  event: Extract<CombatEvent, { type: "shot" }>,
  ctx: CueContext,
): Cue[] {
  const { from, to } = event,
    kind = from.of === "unit" ? ctx.kindOf(from.id) : undefined;
  const shape =
    kind === "torch"
      ? "flame"
      : kind === "lightTank" || from.of === "building"
        ? "shell"
        : "tracer";
  return [
    makeCue(
      shape,
      [from.x / TILE, from.y / TILE],
      from.of === "hero" ? 1.5 : 1,
      ctx.teamOf(from),
      [to.x / TILE, to.y / TILE],
    ),
  ];
}

/** The cues one (deduplicated) engine event starts: a torch's shot is a flame, a tank's or a building's a shell. */
export function cuesOf(event: CombatEvent, ctx: CueContext): Cue[] {
  const at =
    "x" in event
      ? ([event.x / TILE, event.y / TILE] as const)
      : ([0, 0] as const);
  switch (event.type) {
    case "shot":
      return shotCue(event, ctx);
    case "death":
      return [makeCue("boom", at, event.kind === "lightTank" ? 1 : 0.55)];
    case "heroDeath":
      return [makeCue("boom", at, 1.1)];
    case "destroyed": {
      const foot = ctx.site(event.building);
      return foot ? [makeCue("boom", [foot.x, foot.z], 1.8)] : [];
    }
    case "respawn":
      return [makeCue("respawn", at)];
    case "levelUp": {
      const hero = ctx.heroAt(event.seat);
      return hero ? [makeCue("levelUp", [hero.x, hero.z], 1, hero.team)] : [];
    }
    case "cast":
      return castCues(event, ctx, at);
    case "mine":
      return [makeCue("mineBlast", at, 0.8)];
    default:
      return [];
  }
}
