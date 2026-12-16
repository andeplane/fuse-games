import type { WorldView } from "../../engine/view.js";
import { type Cue } from "../cues.js";
import type { Theme } from "../looks.js";
import { laneColor, laneLight } from "../palette.js";
import { UNIT, laneZ } from "../stage-kit.js";
import { type RiderActor } from "./actors.js";
import { type Warden } from "./surges.js";
import { ARCH_X } from "./set.js";
import type { createSparks } from "./sparks.js";

type Sparks = ReturnType<typeof createSparks>;
interface Effects {
  riders: RiderActor[];
  warden: Warden;
  theme: Theme;
  burst: Sparks["burst"];
  bump: (amount: number) => void;
}
function position(view: WorldView, slot: number) {
  const rider = view.riders[slot]!;
  return {
    x: rider.x * UNIT,
    y: Math.max(0, rider.y * UNIT),
    z: laneZ(slot, view.riders.length),
  };
}
function riderEffect(
  cue: Extract<Cue, { slot: number }>,
  view: WorldView,
  { riders, theme, burst, bump }: Effects,
) {
  const actor = riders[cue.slot];
  switch (cue.kind) {
    case "land": {
      if (actor) actor.squash = 1;
      const p = position(view, cue.slot);
      burst({
        x: p.x,
        y: 0.04,
        z: p.z,
        count: 6,
        color: "#ffffff",
        speed: 0.9,
        lift: 0.5,
        gravity: 4,
        size: 0.035,
      });
      break;
    }
    case "jump":
      if (actor) actor.squash = -0.8;
      break;
    case "double": {
      // The second jump kicks off thin air: a stretch and a puff where the feet were.
      if (actor) actor.squash = -0.9;
      const p = position(view, cue.slot);
      burst({
        x: p.x,
        y: p.y,
        z: p.z,
        count: 10,
        color: "#ffffff",
        speed: 1.4,
        lift: -0.6,
        gravity: 2,
        size: 0.045,
      });
      break;
    }
    case "hit": {
      const p = position(view, cue.slot);
      if (actor) actor.flash = 1;
      burst({
        x: p.x + 0.1,
        y: p.y + 0.45,
        z: p.z,
        count: 18,
        color: "#fff6ea",
        speed: 3.2,
        lift: 1,
      });
      burst({
        x: p.x + 0.1,
        y: p.y + 0.45,
        z: p.z,
        count: 12,
        color: laneColor(cue.slot),
        speed: 2.4,
        lift: 0.8,
      });
      bump(cue.out ? 0.22 : 0.13);
      break;
    }
    case "recover": {
      const p = position(view, cue.slot);
      burst({
        x: p.x,
        y: p.y + 0.3,
        z: p.z,
        count: 14,
        color: theme.flip,
        speed: 1.6,
        lift: 1.6,
        gravity: 3,
      });
      break;
    }
    case "dodge":
      if (actor && cue.streak > 0) actor.cheer = 0.4;
      break;
  }
}
function celebrate(slot: number, view: WorldView, burst: Effects["burst"]) {
  const p = position(view, slot);
  burst({
    x: p.x,
    y: p.y + 1,
    z: p.z,
    count: 46,
    color: laneColor(slot),
    speed: 3.6,
    lift: 3,
    gravity: 6,
    size: 0.07,
  });
  burst({
    x: p.x,
    y: p.y + 1,
    z: p.z,
    count: 24,
    color: laneLight(slot),
    speed: 3,
    lift: 2.6,
    gravity: 6,
    size: 0.06,
  });
}

function hurl(
  cue: Extract<Cue, { kind: "volley" }>,
  lanes: number,
  { warden, theme, burst }: Effects,
) {
  warden.hurl();
  for (const lane of cue.lanes)
    burst({
      x: ARCH_X - 0.1,
      y: 0.5,
      z: laneZ(lane, lanes),
      count: 8,
      color: theme.danger,
      speed: 2,
      lift: 0.8,
    });
}

function applaud(
  cue: Extract<Cue, { kind: "round" | "over" }>,
  view: WorldView,
  effects: Effects,
) {
  for (const slot of cue.winners) {
    const winner = effects.riders[slot];
    if (winner) winner.cheer = 1;
    if (cue.kind === "over") celebrate(slot, view, effects.burst);
  }
}

export function react(cues: readonly Cue[], view: WorldView, effects: Effects) {
  for (const cue of cues) {
    if ("slot" in cue) riderEffect(cue, view, effects);
    else if (cue.kind === "volley") hurl(cue, view.riders.length, effects);
    else if (cue.kind === "round" || cue.kind === "over") {
      applaud(cue, view, effects);
    }
  }
}
