/**
 * From simulation events to what the screen and the speakers do about them. Nothing here draws or plays: `planEvent`
 * says which effects, sounds and shake an event deserves, and `EventLedger` makes sure a step that is fed
 * again (a rollback re-simulates steps the renderer has already seen) does not fire them twice.
 */
import type {
  GameEvent,
  RoundView,
  UnitView,
  VictoryKind,
} from "../engine/view.js";
import { teamName } from "./manifest.js";
import type { Sizes } from "./metrics.js";
import { VIEW_WIDTH } from "./layout.js";

import {
  panOf,
  bodyLift,
  NOTHING,
  type Effect,
  type Plan,
  type SoundName,
} from "./effect-plan.js";
export {
  type SoundName,
  type SoundCue,
  type Tone,
  type SpriteEffect,
  type BurstEffect,
  type FlareEffect,
  type FountainEffect,
  type RingEffect,
  type TextEffect,
  type Effect,
  type Plan,
  NO_ART,
  bodyLift,
  mergePlans,
} from "./effect-plan.js";
export * from "./movement-effects.js";
export * from "./event-ledger.js";
function loudness(localSlot: number, ...slots: number[]): number {
  return slots.includes(localSlot) ? 1 : 0.55;
}

const VICTORY_SOUND = {
  military: "victoryMilitary",
  economy: "victoryEconomy",
  snail: "victorySnail",
} as const;

/**
 * The sting a win plays here: the winner's fanfare for the winning side and for a watcher, and the defeat fall for
 * the side that lost. Seats are team 0 on even slots, team 1 on odd.
 */
export const victorySound = (
  kind: VictoryKind,
  team: number,
  localSlot: number,
): SoundName =>
  localSlot >= 0 && localSlot % 2 !== team ? "defeat" : VICTORY_SOUND[kind];

/**
 * How a unit comes apart: no death animation, the body is gone at once and big and small specks of
 * its colour fly from where it was for about a second. A Queen throws more of them, further.
 */
export const DEATH = {
  unit: { big: 30, small: 60, speed: 62 },
  queen: { big: 50, small: 75, speed: 95 },
  life: 1,
  gravity: 70,
} as const;
/** The white flare of a Queen's death: it grows to twelve times a unit-sized spark over half a second. */
export const QUEEN_FLARE = { radius: 48, life: 0.5 } as const;
/** Sparks where two fighters clash: quick bursts one after the other round a white core that lasts three frames. */
export const CLASH = {
  bursts: 5,
  each: 4,
  gap: 0.03,
  life: 1,
  core: 0.05,
} as const;
/** The smaller knock of two bodies bumping, and the puff of dust off a head that was landed on. */
export const BUMP_SPARKS = 10;
export const STOMP_SPECKS = 6;
/** The sheet of two blades meeting, played once where they cross. */
export const CLASH_SHEET = "clash";
/** A claimed gate sends its new colour up for this long. */
export const CLAIM_SECONDS = 1;
/** Bits of shell when a Queen hatches. */
/**
 * Bits of shell when a Queen hatches: the egg's own yellow, a few of her team's colour, round a short white flare
 * `lift` pixels over the egg's foot.
 */
export const HATCH = {
  count: 26,
  trim: 10,
  life: 0.7,
  flare: 7,
  lift: 7,
} as const;

function specks(
  at: { x: number; y: number },
  team: number,
  shape: { big: number; small: number; speed: number },
): Effect[] {
  const common = {
    kind: "burst" as const,
    ...at,
    tone: "team" as const,
    team,
    life: DEATH.life,
    gravity: DEATH.gravity,
  };
  return [
    { ...common, count: shape.big, speed: shape.speed * 0.7, size: 2 },
    { ...common, count: shape.small, speed: shape.speed, size: 1 },
  ];
}

interface EventContext {
  view: RoundView;
  localSlot: number;
  sizes: Sizes;
  unit: (slot: number) => UnitView | undefined;
}

/** What one event starts. `view` is the step the event happened on; positions come from it. */
export function planEvent(
  event: GameEvent,
  view: RoundView,
  localSlot: number,
  sizes: Sizes,
): Plan {
  const unit = (slot: number): UnitView | undefined => view.units[slot];
  const context = { view, localSlot, sizes, unit };
  return (
    planDefeat(event, context) ??
    planContact(event, context) ??
    planBerry(event, context) ??
    planGate(event, context) ??
    planGateChange(event, context) ??
    planSnail(event, context) ??
    planRound(event, context)
  );
}

function planDefeat(
  event: GameEvent,
  { localSlot, sizes, unit }: EventContext,
): Plan | undefined {
  switch (event.type) {
    case "kill": {
      const victim = unit(event.victim);
      if (!victim) return NOTHING;
      const y = victim.y - bodyLift(victim, sizes);
      // A Queen's death is announced by its own event on the same step.
      if (victim.kind === "queen") return NOTHING;
      return {
        effects: specks({ x: victim.x, y }, victim.team, DEATH.unit),
        sounds: [
          {
            name: "kill",
            volume: loudness(localSlot, event.victim, event.killer),
            pan: panOf(victim.x),
          },
        ],
        shake: 0,
      };
    }
    case "queenKill": {
      const victim = unit(event.victim);
      if (!victim) return NOTHING;
      const y = victim.y - bodyLift(victim, sizes);
      return {
        effects: [
          { kind: "flare", x: victim.x, y, ...QUEEN_FLARE },
          ...specks({ x: victim.x, y }, victim.team, DEATH.queen),
        ],
        sounds: [{ name: "queenKill", volume: 1, pan: panOf(victim.x) }],
        shake: 1,
      };
    }
  }
  return undefined;
}

function bouncePoint(
  event: Extract<GameEvent, { type: "bounce" }>,
  a: UnitView,
  b: UnitView,
  sizes: Sizes,
) {
  // The engine says where the bodies met; an event from before it did is placed between the two.
  return event.x !== undefined && event.y !== undefined
    ? { x: event.x, y: event.y }
    : {
        x: Math.abs(b.x - a.x) > VIEW_WIDTH / 2 ? a.x : a.x + (b.x - a.x) / 2,
        y: (a.y - bodyLift(a, sizes) + b.y - bodyLift(b, sizes)) / 2,
      };
}
function planContact(
  event: GameEvent,
  { localSlot, sizes, unit }: EventContext,
): Plan | undefined {
  switch (event.type) {
    case "glance": {
      // Sword on sword: the blades' flash where they crossed, a white core and sparks thrown from it.
      const at = { x: event.x, y: event.y };
      return {
        effects: [
          { kind: "sprite", sheet: CLASH_SHEET, ...at, flip: false },
          { kind: "flare", ...at, radius: 4, life: CLASH.core },
          ...Array.from({ length: CLASH.bursts }, (_, index): Effect => ({
            kind: "burst",
            ...at,
            tone: index % 2 === 0 ? "white" : "gold",
            team: -1,
            count: CLASH.each,
            speed: 75,
            life: CLASH.life,
            size: 1,
            delay: index * CLASH.gap,
          })),
        ],
        sounds: [
          {
            name: "glance",
            volume: loudness(localSlot, event.a, event.b),
            pan: panOf(event.x),
          },
        ],
        shake: 0,
      };
    }
    case "bounce": {
      const a = unit(event.a),
        b = unit(event.b);
      if (!a || !b) return NOTHING;
      const at = bouncePoint(event, a, b, sizes);
      return {
        effects: [
          { kind: "flare", ...at, radius: 2, life: CLASH.core },
          {
            kind: "burst",
            ...at,
            tone: "white",
            team: -1,
            count: BUMP_SPARKS,
            speed: 60,
            life: 0.35,
            size: 1,
          },
        ],
        sounds: [
          {
            name: "bounce",
            volume: loudness(localSlot, event.a, event.b) * 0.8,
            pan: panOf(at.x),
          },
        ],
        shake: 0,
      };
    }
    case "stomped":
      // Landed on: a puff of dust off the head and a few specks, as the one above springs away.
      return {
        effects: [
          {
            kind: "sprite",
            sheet: "flap-puff",
            x: event.x,
            y: event.y - 1,
            flip: false,
          },
          {
            kind: "burst",
            x: event.x,
            y: event.y,
            tone: "white",
            team: -1,
            count: STOMP_SPECKS,
            speed: 45,
            life: 0.3,
            size: 1,
          },
        ],
        sounds: [
          {
            name: "stomp",
            volume: loudness(localSlot, event.slot, event.by) * 0.8,
            pan: panOf(event.x),
          },
        ],
        shake: 0,
      };
    case "attack": {
      const who = unit(event.slot);
      if (!who) return NOTHING;
      // The push-off: a puff where the dash began, blown backwards.
      return {
        effects: [
          {
            kind: "sprite",
            sheet: "flap-puff",
            x: who.x - who.facing * 5,
            y: who.y - bodyLift(who, sizes),
            flip: who.facing < 0,
          },
        ],
        sounds: [
          {
            name: "attack",
            volume: event.slot === localSlot ? 0.8 : 0.3,
            pan: panOf(who.x),
          },
        ],
        shake: 0,
      };
    }
    case "bump":
      // Not emitted since rules 4: bodies that bump arrive as `bounce`.
      return NOTHING;
  }
  return undefined;
}

function planBerry(
  event: GameEvent,
  { view, localSlot, sizes, unit }: EventContext,
): Plan | undefined {
  switch (event.type) {
    case "berryPickup": {
      const who = unit(event.slot);
      if (!who) return NOTHING;
      return {
        effects: [
          {
            kind: "sprite",
            sheet: "berry-pop",
            x: who.x,
            y: who.y - sizes[who.kind] - 3,
            flip: false,
          },
        ],
        sounds: [
          {
            name: "pickup",
            volume: loudness(localSlot, event.slot) * 0.8,
            pan: panOf(who.x),
          },
        ],
        shake: 0,
      };
    }
    case "berryDrop":
      return NOTHING;
    case "berryKick": {
      const who = unit(event.slot);
      if (!who) return NOTHING;
      return {
        effects: [
          {
            kind: "burst",
            x: who.x + who.facing * 6,
            y: who.y - 4,
            tone: "berry",
            team: -1,
            count: 4,
            speed: 50,
            life: 0.25,
          },
        ],
        sounds: [
          {
            name: "kick",
            volume: loudness(localSlot, event.slot) * 0.8,
            pan: panOf(who.x),
          },
        ],
        shake: 0,
      };
    }
    case "berryDeposit":
    case "berryKickIn": {
      const hole = view.hives[event.team]?.[event.hole];
      if (!hole) return NOTHING;
      // No number here: the hive's holes count.
      return {
        effects: [
          {
            kind: "sprite",
            sheet: "berry-pop",
            x: hole.x,
            y: hole.y,
            flip: false,
          },
          {
            kind: "burst",
            x: hole.x,
            y: hole.y,
            tone: "berry",
            team: -1,
            count: 8,
            speed: 55,
            life: 0.4,
          },
          {
            kind: "ring",
            x: hole.x,
            y: hole.y,
            tone: "team",
            team: event.team,
            radius: 14,
          },
        ],
        sounds: [
          {
            name: "deposit",
            volume: loudness(localSlot, event.slot) * 0.9,
            pan: panOf(hole.x),
          },
        ],
        shake: 0,
      };
    }
    case "berryRegrow":
      return {
        effects: view.piles.map((pile) => ({
          kind: "ring" as const,
          x: pile.x,
          y: pile.y - 8,
          tone: "berry" as const,
          team: -1,
          radius: 22,
        })),
        sounds: [{ name: "regrow", volume: 0.7, pan: 0 }],
        shake: 0,
      };
  }
  return undefined;
}

function planGate(
  event: GameEvent,
  { view, localSlot, sizes, unit }: EventContext,
): Plan | undefined {
  switch (event.type) {
    case "gateOffer": {
      const gate = view.gates[event.gate];
      if (!gate) return NOTHING;
      return {
        effects: [],
        sounds: [
          {
            name: "gateEnter",
            volume: event.slot === localSlot ? 0.9 : 0.4,
            pan: panOf(gate.x),
          },
        ],
        shake: 0,
      };
    }
    case "gateLock": {
      const gate = view.gates[event.gate];
      if (!gate) return NOTHING;
      // The doors shut on the Worker: a ring of its colour off the doorway.
      return {
        effects: [
          {
            kind: "ring",
            x: gate.x,
            y: gate.y - Math.round(sizes.worker / 2),
            tone: "team",
            team: unit(event.slot)?.team ?? -1,
            radius: 12,
          },
        ],
        sounds: [
          {
            name: "gateLock",
            volume: loudness(localSlot, event.slot) * 0.8,
            pan: panOf(gate.x),
          },
        ],
        shake: 0,
      };
    }
    case "depositStart": {
      const hole = view.hives[event.team]?.[event.hole];
      if (!hole) return NOTHING;
      // Climbing in: a small ring off the hole; the berry itself counts later, with its own flash.
      return {
        effects: [
          {
            kind: "ring",
            x: hole.x,
            y: hole.y,
            tone: "berry",
            team: -1,
            radius: 7,
          },
        ],
        sounds: [
          {
            name: "pickup",
            volume: loudness(localSlot, event.slot) * 0.5,
            pan: panOf(hole.x),
          },
        ],
        shake: 0,
      };
    }
  }
  return undefined;
}

function planGateChange(
  event: GameEvent,
  { view, localSlot, sizes, unit }: EventContext,
): Plan | undefined {
  switch (event.type) {
    case "gateUse": {
      const gate = view.gates[event.gate];
      const who = unit(event.slot);
      if (!gate || !who) return NOTHING;
      // A new Warrior rises out of the top of the gate; the speed gate only lights up.
      const rising: Effect[] =
        event.kind === "warrior"
          ? [
              {
                kind: "sprite",
                sheet: `gate-emerge${who.speed ? "-speed" : ""}-${teamName(who.team)}`,
                x: gate.x,
                y: gate.y - 1,
                flip: false,
                slot: event.slot,
              },
            ]
          : [];
      return {
        effects: [
          ...rising,
          {
            kind: "burst",
            x: gate.x,
            y: gate.y - Math.round(sizes.gate / 2),
            tone: event.kind === "speed" ? "gold" : "team",
            team: who.team,
            count: 18,
            speed: 85,
            life: 0.6,
          },
          {
            kind: "ring",
            x: gate.x,
            y: gate.y - Math.round(sizes.gate / 2),
            tone: "white",
            team: who.team,
            radius: 30,
          },
        ],
        sounds: [
          {
            name: "gateUse",
            volume: loudness(localSlot, event.slot),
            pan: panOf(gate.x),
          },
        ],
        shake: 0,
      };
    }
    case "gateClaim": {
      const gate = view.gates[event.gate];
      if (!gate) return NOTHING;
      return {
        effects: [
          {
            kind: "ring",
            x: gate.x,
            y: gate.y - Math.round(sizes.gate / 2),
            tone: "team",
            team: event.team,
            radius: 26,
          },
          {
            kind: "fountain",
            x: gate.x,
            y: gate.y - 1,
            width: sizes.gate,
            tone: "team",
            team: event.team,
            count: 36,
            seconds: CLAIM_SECONDS,
          },
        ],
        sounds: [
          {
            name: "gateClaim",
            volume: loudness(localSlot, event.slot) * 0.9,
            pan: panOf(gate.x),
          },
        ],
        shake: 0,
      };
    }
  }
  return undefined;
}

function planSnail(
  event: GameEvent,
  { view, localSlot, sizes, unit }: EventContext,
): Plan | undefined {
  switch (event.type) {
    case "snailMount":
      return {
        effects: [
          {
            kind: "ring",
            x: view.snail.x,
            y: view.snail.y - Math.round(sizes.snail / 2),
            tone: "team",
            team: unit(event.slot)?.team ?? -1,
            radius: 20,
          },
        ],
        sounds: [
          {
            name: "snailMount",
            volume: loudness(localSlot, event.slot) * 0.9,
            pan: panOf(view.snail.x),
          },
        ],
        shake: 0,
      };
    case "snailCatch": {
      const victim = unit(event.victim);
      const mouth = {
        x: view.snail.x + view.snail.facing * sizes.snailFront,
        y: view.snail.y - Math.round(sizes.snail / 3),
      };
      return {
        effects: [
          { kind: "flare", ...mouth, radius: 3, life: CLASH.core },
          {
            kind: "burst",
            ...mouth,
            tone: "team",
            team: victim?.team ?? -1,
            count: 6,
            speed: 45,
            life: 0.35,
            size: 1,
          },
        ],
        sounds: [
          {
            name: "snailCatch",
            volume: loudness(localSlot, event.victim, event.rider),
            pan: panOf(view.snail.x),
          },
        ],
        shake: 0,
      };
    }
    case "snailEat": {
      const victim = unit(event.victim);
      return {
        effects: [
          {
            kind: "burst",
            x: view.snail.x + view.snail.facing * sizes.snailFront,
            y: view.snail.y - Math.round(sizes.snail / 3),
            tone: "team",
            team: victim?.team ?? -1,
            count: 10,
            speed: 60,
            life: 0.5,
          },
        ],
        sounds: [
          {
            name: "snailEat",
            volume: loudness(localSlot, event.victim, event.rider),
            pan: panOf(view.snail.x),
          },
        ],
        shake: 0,
      };
    }
    case "snailFree":
      return NOTHING;
  }
  return undefined;
}

function planRound(
  event: GameEvent,
  { view, localSlot, sizes, unit }: EventContext,
): Plan {
  switch (event.type) {
    case "respawn": {
      const who = unit(event.slot);
      if (!who) return NOTHING;
      // The shell flies from the egg she broke out of; a Queen the engine names no egg for hatches where she is.
      const egg = view.spares[who.team]?.[event.egg ?? -1];
      const shell = egg
        ? { x: egg.x, y: egg.y - HATCH.lift }
        : { x: who.x, y: who.y - bodyLift(who, sizes) };
      const hatch: Effect[] = [
        { kind: "flare", ...shell, radius: HATCH.flare, life: 0.18 },
        {
          kind: "burst",
          ...shell,
          tone: "gold",
          team: who.team,
          count: HATCH.count,
          speed: 70,
          life: HATCH.life,
        },
        {
          kind: "burst",
          ...shell,
          tone: "team",
          team: who.team,
          count: HATCH.trim,
          speed: 45,
          life: HATCH.life,
          size: 1,
        },
      ];
      return {
        effects:
          // A Worker's beam; a Queen breaks out of her egg.
          who.kind === "queen"
            ? hatch
            : [
                {
                  kind: "sprite",
                  sheet: `respawn-${teamName(who.team)}`,
                  x: who.x,
                  y: who.y - 1,
                  flip: false,
                },
              ],
        sounds: [
          {
            name: "respawn",
            volume: loudness(localSlot, event.slot) * 0.7,
            pan: panOf(who.x),
          },
        ],
        shake: 0,
      };
    }
    case "victory":
      return {
        effects: [],
        sounds: [
          {
            name: victorySound(event.kind, event.team, localSlot),
            volume: 1,
            pan: 0,
          },
        ],
        shake: 0,
      };
    default:
      // An event this renderer has no effect for yet: the engine may add kinds before the renderer draws them.
      return NOTHING;
  }
}
