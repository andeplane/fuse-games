/* Source-derived OpenLieroX Classic composition for Fuse's deterministic input log.
 * Altered TypeScript port; original code under LGPL, based on Jason Boettcher's
 * work and enhancements by Dark Charlie, Albert Zeyer and OpenLieroX contributors.
 * Pinned source: 0a20c6d0a10ed63b28a15f05c771913c294efbf6.
 * Ordering follows PhysicsLX56.cpp and CClient_Game.cpp; see SOURCE-PARITY.md.
 */
import type { World, Worm } from "./model.js";
import type { CombatPorts } from "./combat-types.js";
import type { MatchRandom } from "./match-types.js";
import { asPhysicsTerrain } from "./terrain.js";
import type { PhysicsTerrainPort } from "./physics-types.js";
import { collectBonus, simulateBonuses } from "./match.js";
import { recordPosition } from "./history.js";
import {
  prepareWeaponShot,
  stepWeaponTimers,
  stepClientWeapon,
} from "./weapons.js";
import { stepProjectiles } from "./projectiles.js";
import { JUMP, INPUT_MASK, stepWorm, stepWormWithControls } from "./physics.js";
import { aiTerrain, type AiTerrain } from "./ai-geometry.js";
import {
  aiNow,
  emptyAiControls,
  type NativeAiFrame,
  type NativeAiState,
} from "./ai-state.js";
import { advanceAiSearch } from "./ai-path.js";
import { respawnAi, inputAi, syncAiBonusPosition } from "./ai-controller.js";
import { PHYSICS_MS, OUTER_MS } from "./classic-clock.js";

interface ClientFrame {
  world: World;
  inputs: ReadonlyMap<string, number>;
  terrain: PhysicsTerrainPort;
  nativeMap: AiTerrain;
  ports: CombatPorts;
  random: MatchRandom;
}
export function resetBotInput(world: World, worm: Worm) {
  if (worm.ai) respawnAi(nativeAiFrame(world, worm, worm.ai));
}

function nativeAiFrame(
  world: World,
  worm: Worm,
  ai: NativeAiState,
  map: AiTerrain = aiTerrain(world.terrain),
  physicsTerrain: PhysicsTerrainPort = asPhysicsTerrain(world.terrain),
): NativeAiFrame {
  return {
    world,
    worm,
    ai,
    shared: world.aiShared,
    terrain: map,
    physicsTerrain,
    targets: world.worms.filter((entry) => entry.alive),
    deltaMs: OUTER_MS,
    controls: emptyAiControls(),
  };
}

function sampleRespawn(
  { world, nativeMap, terrain }: ClientFrame,
  worm: Worm,
  input: number,
) {
  if (worm.ai) {
    worm.input = 0;
    if (worm.weaponsReady)
      inputAi(nativeAiFrame(world, worm, worm.ai, nativeMap, terrain));
    return;
  }
  const pressed = input & ~worm.input;
  worm.input = input;
  // Native CWormHuman accepts a new jump only after bCanRespawnNow; fire and early/held jumps do not request it.
  if (pressed & JUMP && worm.canRespawnNow) worm.respawnRequested = true;
}

function stepParticipant(frame: ClientFrame, worm: Worm) {
  const { world, nativeMap, terrain, inputs, random } = frame;
  const input = (inputs.get(worm.id) ?? 0) & INPUT_MASK;
  const inputDtMs = world.elapsedMs - worm.lastInputTimeMs;
  worm.lastInputTimeMs = world.elapsedMs;
  if (!worm.alive) return sampleRespawn(frame, worm, input);
  const nativeFrame = worm.ai
    ? nativeAiFrame(world, worm, worm.ai, nativeMap, terrain)
    : undefined;
  if (nativeFrame && worm.weaponsReady) inputAi(nativeFrame);
  if (nativeFrame) worm.input = 0;
  const controls = nativeFrame
    ? stepWormWithControls(
        worm,
        world.worms,
        terrain,
        nativeFrame.controls,
        PHYSICS_MS,
      )
    : stepWorm(
        worm,
        world.worms,
        terrain,
        input,
        PHYSICS_MS,
        undefined,
        inputDtMs,
        worm.weaponsReady,
      );
  if (controls.weaponSlot !== null) worm.weapon = controls.weaponSlot;
  worm.weapon = (((worm.weapon + controls.weaponDelta) % 5) + 5) % 5;
  stepWeaponTimers(worm, PHYSICS_MS, world.settings.loadingTime);
  recordPosition(worm.positionRecordings, worm);
  // Native client checks bonus pickups after worm physics and before the server shot.
  for (const bonus of [...world.bonuses].sort((a, b) => a.id - b.id)) {
    if (collectBonus(worm, bonus, random))
      world.bonuses.splice(world.bonuses.indexOf(bonus), 1);
  }
  if (controls.shoot) {
    const shot = prepareWeaponShot(world, worm);
    if (shot) world.pendingShots.push(shot);
    stepClientWeapon(worm, OUTER_MS);
  }
}

export function syncBonusTargets({ world, nativeMap, terrain }: ClientFrame) {
  for (const worm of world.worms)
    if (worm.ai)
      syncAiBonusPosition(
        nativeAiFrame(world, worm, worm.ai, nativeMap, terrain),
      );
}

export function advanceClient(frame: ClientFrame) {
  const { world, terrain, ports, nativeMap } = frame;
  for (const worm of world.worms)
    if (worm.ai) advanceAiSearch(worm.ai.search, nativeMap, aiNow({ world }));
  while (world.lastClientPhysicsMs + PHYSICS_MS <= world.elapsedMs) {
    world.lastClientPhysicsMs += PHYSICS_MS;
    for (const worm of world.worms) stepParticipant(frame, worm);
    stepProjectiles(world, world.worms, ports, PHYSICS_MS);
    simulateBonuses(world.bonuses, terrain, PHYSICS_MS);
    syncBonusTargets(frame);
  }
}
