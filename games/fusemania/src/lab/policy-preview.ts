import type { LabChart } from "./charts.js";
import type { RhythmResult } from "./rhythm.js";
import {
  selectPolicyEvents,
  type Level,
  type RhythmPolicy,
} from "./rhythm-policy.js";
import { RHYTHM_POLICIES } from "./rhythm-policies.js";
import { completeRhythmEvents } from "./complete-rhythm.js";

export function songPolicies(songId: string) {
  return RHYTHM_POLICIES[songId.replace(/^dsp-/, "")];
}

export function policyDescription(
  level: Level,
  policy: RhythmPolicy | undefined,
  hasPolicies: boolean,
) {
  if (!policy)
    return hasPolicies
      ? "Raw musical events. Choose Easy–Challenge to apply a Decisions policy."
      : "No Decisions policy cached for this song yet. Raw detection is available.";
  if (level === "Challenge")
    return "Challenge keeps the full detected rhythm, with fine beat-grid timing and no density or stream suppression.";
  return `Decisions: budget ${policy.targetNps} rows/s · peak ${policy.peakNps2s} rows/s over 2 s · subdivisions ${policy.subdivisions.join("/")} per beat · streams ≤${policy.maxStreamBeats} beats, recovery ${policy.recoveryBeats} beats. Clicks snap to the song's grid.`;
}

export function adjustedRhythm(
  rawRhythm: RhythmResult,
  timing: LabChart["timing"],
  level: Level,
  policy: RhythmPolicy | undefined,
): RhythmResult {
  const { start, end } = rawRhythm.options;
  return {
    ...rawRhythm,
    events: policy
      ? level === "Challenge"
        ? completeRhythmEvents(rawRhythm.events, timing, start, end)
        : selectPolicyEvents(rawRhythm.events, timing, start, end, policy)
      : rawRhythm.events,
  };
}
