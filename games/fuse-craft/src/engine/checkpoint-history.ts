import { EVENT_TYPES, TIMELINE } from "./timeline.js";
import { type Player, type World } from "./types.ts";
import { integer, record } from "./setup.js";

function invalidFields(w: World, o: World["outcomes"][number]) {
  return (
    (o.cell !== undefined && !integer(o.cell, 0, w.map.cells.length - 1)) ||
    (o.fromCell !== undefined &&
      !integer(o.fromCell, 0, w.map.cells.length - 1)) ||
    (o.amount !== undefined && !integer(o.amount)) ||
    (o.type === "shielded" &&
      (!integer(o.cell, 0, w.map.cells.length - 1) ||
        !integer(o.fromCell, 0, w.map.cells.length - 1) ||
        !integer(o.amount, 1))) ||
    (o.resource !== undefined &&
      !["biomass", "insight"].includes(o.resource)) ||
    (o.reason !== undefined &&
      (typeof o.reason !== "string" || o.reason.length > 256))
  );
}
export function checkOutcomes(w: World, owners: ReadonlyMap<string, Player>) {
  for (const o of w.outcomes)
    if (
      !o ||
      !owners.has(o.playerId) ||
      !integer(o.tick, 0, w.tick) ||
      ![
        "rejected",
        "queued",
        "dropped",
        "stalled",
        "dispatched",
        "constructed",
        "researched",
        "researchStarted",
        "income",
        "damage",
        "shielded",
        "destroyed",
        "eliminated",
        "claimed",
        "dominating",
        "dominanceBroken",
      ].includes(o.type) ||
      invalidFields(w, o)
    )
      throw new Error("checkpoint: invalid events");
}
export function checkTimeline(w: World, owners: ReadonlyMap<string, Player>) {
  if (
    !Array.isArray(w.timeline) ||
    w.timeline.length > TIMELINE.maxSamples ||
    w.timeline.some(
      (sample, i) =>
        !record(sample) ||
        !integer(sample.tick, 0, w.tick) ||
        (i > 0 && sample.tick <= w.timeline[i - 1]!.tick) ||
        !Array.isArray(sample.players) ||
        sample.players.length !== w.players.length ||
        sample.players.some(
          (entry, j) =>
            !record(entry) ||
            entry.id !== w.players[j]!.id ||
            (
              [
                "territory",
                "structures",
                "weapons",
                "biomassEarned",
                "insightEarned",
                "damage",
                "lost",
                "biomass",
              ] as const
            ).some((key) => !integer(entry[key])),
        ),
    ) ||
    !Array.isArray(w.events) ||
    w.events.length > TIMELINE.maxEvents ||
    w.events.some(
      (e) =>
        !record(e) ||
        !integer(e.tick, 0, w.tick) ||
        !owners.has(e.playerId) ||
        !(EVENT_TYPES as readonly string[]).includes(e.type) ||
        (e.detail !== undefined &&
          (typeof e.detail !== "string" || e.detail.length > 64)),
    )
  )
    throw new Error("checkpoint: invalid timeline");
}
