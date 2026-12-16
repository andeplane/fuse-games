import type { UnitView } from "../engine/view.js";
import { panOf, type Effect, type Plan } from "./effect-plan.js";
/** Specks of dust a Worker's jump kicks off the ground. */
export const JUMP_DUST = 5;

/** The puff and the sound of one flap or jump. */
export function planFlap(unit: UnitView, localSlot: number): Plan {
  const winged = unit.kind !== "worker";
  const dust: Effect[] = winged
    ? []
    : [
        {
          kind: "burst",
          x: unit.x,
          y: unit.y - 1,
          tone: "white",
          team: -1,
          count: JUMP_DUST,
          speed: 28,
          life: 0.3,
          size: 1,
          gravity: 90,
        },
      ];
  return {
    effects: [
      {
        kind: "sprite",
        sheet: "flap-puff",
        x: unit.x - (winged ? unit.facing * 4 : 0),
        y: unit.y - (winged ? 2 : 1),
        flip: unit.facing < 0,
      },
      ...dust,
    ],
    sounds: [
      {
        name: winged ? "flap" : "jump",
        volume: unit.slot === localSlot ? 0.7 : 0.22,
        pan: panOf(unit.x),
      },
    ],
    shake: 0,
  };
}

/**
 * The dust a landing raises and the thud under it. `strength` is 0 for a step off a ledge and 1 for a full fall;
 * a feather-light touch stays silent so walking along a row of platforms does not knock.
 */
export const LAND_HEARD = 0.25;

export function planLanding(
  unit: UnitView,
  strength: number,
  localSlot: number,
): Plan {
  const heard = strength >= LAND_HEARD;
  return {
    effects: [
      {
        kind: "sprite",
        sheet: "flap-puff",
        x: unit.x,
        y: unit.y - 1,
        flip: unit.facing < 0,
      },
    ],
    sounds: heard
      ? [
          {
            name: "land",
            volume:
              (unit.slot === localSlot ? 0.6 : 0.2) *
              Math.min(1, 0.5 + strength),
            pan: panOf(unit.x),
          },
        ]
      : [],
    shake: 0,
  };
}
