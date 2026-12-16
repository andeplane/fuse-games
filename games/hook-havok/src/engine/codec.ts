import { overlaps, supported } from "./collision.js";
import {
  MIN_FEET,
  snapshotFloor,
  MAX_COUNTER,
  createWorld,
  S,
  HOOK_SPEED,
  ROPE_MIN,
  HALF,
  BODY,
  type Hook,
  type Input,
  type Tuning,
  type World,
} from "./world.js";
import { MAPS, blocks } from "./maps.js";
import { CHARGE_TICKS, FALL_RESPAWN, KO_RESPAWN } from "./bomb-rules.js";
import { PAD_VY, hazardsLive, padsLive } from "./zones.js";
import { DASH_TICKS } from "./power-rules.js";
import { decodeCombat } from "./combat-codec.js";
import { integer, plain } from "./snapshot-values.js";
import { parseInput, parseTuning } from "./snapshot-fields.js";
export { integer, plain } from "./snapshot-values.js";
export { parseInput, parseTuning, TUNING_BOUNDS } from "./snapshot-fields.js";

type Snapshot = Record<string, unknown>;
type Movement = Pick<
  World,
  "slot" | "tick" | "x" | "feet" | "vx" | "vy" | "grounded" | "airJump"
>;
type Actions = Pick<
  World,
  | "bonusJumps"
  | "dash"
  | "coyote"
  | "buffer"
  | "respawn"
  | "deaths"
  | "charge"
  | "facing"
>;

function validJumpState(raw: Snapshot, tuning: Tuning) {
  return !(
    typeof raw.grounded !== "boolean" ||
    typeof raw.airJump !== "boolean" ||
    (tuning.jumpMode === "single" && raw.airJump) ||
    (raw.respawn && raw.airJump) ||
    (raw.grounded && tuning.jumpMode === "double" && !raw.airJump)
  );
}

// The persisted velocity bound includes transient impulses above the movement cap.
const MAX_SAVED_SPEED = 18000;
function validMovement(
  raw: Snapshot,
  tuning: Tuning,
): raw is Snapshot & Movement {
  // Positions are bounded by the selected map's size (12A).
  const { width, height } = MAPS[tuning.map];
  return !(
    !integer(raw.slot, 0, 4) ||
    !integer(raw.tick, 0, MAX_COUNTER * 3) ||
    !integer(raw.x, HALF, width * S - HALF) ||
    !integer(raw.feet, MIN_FEET, snapshotFloor(height)) ||
    !integer(raw.vx, -MAX_SAVED_SPEED, MAX_SAVED_SPEED) ||
    // Only a pad launch rises faster than the speed cap, and it leaves the
    // ground: every landing zeroes vy and a pad launch clears grounded.
    !integer(
      raw.vy,
      padsLive(tuning) && raw.grounded === false ? PAD_VY : -MAX_SAVED_SPEED,
      MAX_SAVED_SPEED,
    ) ||
    !validJumpState(raw, tuning)
  );
}
function validPowerState(raw: Snapshot) {
  return !(
    // Power-granted air actions and dashes; the arena checks the power.
    !integer(raw.bonusJumps, 0, 2) ||
    !integer(raw.dash, 0, DASH_TICKS) ||
    ((raw.respawn || raw.grounded) && raw.dash) ||
    (raw.respawn && raw.bonusJumps)
  );
}
function validActions(
  raw: Snapshot,
  tuning: Tuning,
  input: Input,
): raw is Snapshot & Actions {
  return !(
    !validPowerState(raw) ||
    !integer(raw.coyote, 0, 6) ||
    !integer(raw.buffer, 0, 6) ||
    // Only a bomb or hazard knockout keeps a keeper out longer than a fall.
    !integer(
      raw.respawn,
      0,
      tuning.bomb === "off" && !hazardsLive(tuning) ? FALL_RESPAWN : KO_RESPAWN,
    ) ||
    !integer(raw.deaths, 0, MAX_COUNTER) ||
    !integer(raw.charge, 0, tuning.bomb === "off" ? 0 : CHARGE_TICKS) ||
    // A charge only grows while the button is held, and dies with the keeper.
    (raw.charge && (raw.respawn || !input.bomb)) ||
    (raw.facing !== -1 && raw.facing !== 1)
  );
}
function validAttachment(h: Hook, tuning: Tuning): boolean {
  const p = MAPS[tuning.map].platforms[h.platform];
  if (!p || h.vx !== 0 || h.vy !== 0) return false;
  // While attached, distance is the rope length.
  if (h.distance < ROPE_MIN * S || h.distance > tuning.range * S) return false;
  const [x, y, w, height] = p;
  const onX =
    (Math.abs(h.x - x * S) <= 1 || Math.abs(h.x - (x + w) * S) <= 1) &&
    h.y >= y * S - 1 &&
    h.y <= (y + height) * S + 1;
  const onY =
    (Math.abs(h.y - y * S) <= 1 || Math.abs(h.y - (y + height) * S) <= 1) &&
    h.x >= x * S - 1 &&
    h.x <= (x + w) * S + 1;
  return onX || onY;
}
function validHookPhase(h: Hook, tuning: Tuning): boolean {
  switch (h.phase) {
    case "attached":
      return validAttachment(h, tuning);
    case "ready":
      return !(
        h.x ||
        h.y ||
        h.vx ||
        h.vy ||
        h.life ||
        h.distance ||
        h.platform !== -1
      );
    case "flying":
      return !!h.life && !!(h.vx || h.vy) && h.platform === -1;
    case "retracting":
      return h.life > 0 && h.life <= 6;
  }
}
function decodeHook(h: Snapshot, tuning: Tuning): Hook | undefined {
  const { width, height } = MAPS[tuning.map];
  if (
    typeof h.phase !== "string" ||
    !["ready", "flying", "attached", "retracting"].includes(h.phase) ||
    !integer(h.x, -2000 * S, (width + 1400) * S) ||
    !integer(h.y, -3000 * S, (height + 2100) * S) ||
    !integer(h.vx, -HOOK_SPEED * S, HOOK_SPEED * S) ||
    !integer(h.vy, -HOOK_SPEED * S, HOOK_SPEED * S) ||
    !integer(h.life, 0, 60) ||
    !integer(h.distance, 0, tuning.range * S + 2) ||
    !integer(h.platform, -1, MAPS[tuning.map].platforms.length - 1)
  )
    return;

  const hook: Hook = {
    phase: h.phase as World["hook"]["phase"],
    x: h.x,
    y: h.y,
    vx: h.vx,
    vy: h.vy,
    life: h.life,
    distance: h.distance,
    platform: h.platform,
  };
  return validHookPhase(hook, tuning) ? hook : undefined;
}

function validPosition(
  raw: Movement & Actions,
  tuning: Tuning,
  hook: Hook,
): boolean {
  const { height } = MAPS[tuning.map];
  if (
    !raw.respawn &&
    raw.grounded &&
    !supported(raw.x, raw.feet, MAPS[tuning.map].platforms)
  )
    return false;
  // A keeper in play never rests inside a solid block.
  if (!raw.respawn && overlaps(raw.x, raw.feet, blocks(tuning.map)))
    return false;
  if (
    raw.respawn &&
    (raw.feet - BODY <= height * S ||
      raw.vx ||
      raw.vy ||
      hook.phase !== "ready")
  )
    return false;

  return true;
}
/** Rebuild only after every field passes. No aliases into untrusted snapshot data. */
export function decodeWorld(raw: unknown): World | undefined {
  if (
    !plain(raw) ||
    Object.keys(raw).length !== Object.keys(createWorld()).length
  )
    return;
  const input = parseInput(raw.input),
    previous = parseInput(raw.previous),
    tuning = parseTuning(raw.tuning),
    h = raw.hook;
  if (
    !input ||
    !previous ||
    !tuning ||
    !plain(h) ||
    Object.keys(h).length !== 8
  )
    return;
  if (!validMovement(raw, tuning) || !validActions(raw, tuning, input)) return;
  const hook = decodeHook(h, tuning);
  if (!hook) return;
  if (!validPosition(raw, tuning, hook)) return;
  const combat = decodeCombat(
    raw.combat,
    tuning.experiment,
    raw.tick,
    tuning.map,
  );
  if (!combat) return;
  return {
    combat,
    slot: raw.slot,
    tick: raw.tick,
    x: raw.x,
    feet: raw.feet,
    vx: raw.vx,
    vy: raw.vy,
    grounded: raw.grounded,
    airJump: raw.airJump,
    bonusJumps: raw.bonusJumps,
    dash: raw.dash,
    coyote: raw.coyote,
    buffer: raw.buffer,
    respawn: raw.respawn,
    deaths: raw.deaths,
    charge: raw.charge,
    facing: raw.facing,
    input,
    previous,
    tuning,
    hook,
  };
}
