import type { World, Enemy } from "../game/simulation.js";
import {
  TILE_HEIGHT,
  TILE_WIDTH,
  type FuseLevel as Level,
} from "../levels/index.js";
import { spriteFrame } from "./atlas.js";
export type Sprite = (id: number, x: number, y: number, feet?: boolean) => void;

// Walk right, walk left, stunned, kicked. Each range is eight painted poses.
const pestFrames: Readonly<
  Record<number, readonly [number, number, number, number]>
> = {
  7: [750, 758, 780, 770],
  15: [1100, 1108, 1130, 1120],
  19: [1140, 1148, 1170, 1160],
  23: [1205, 1213, 1229, 1221],
  27: [1250, 1258, 1274, 1266],
  52: [4000, 4010, 4030, 4020],
  56: [4040, 4050, 4070, 4060],
  66: [6000, 6008, 6000, 6016],
  74: [6025, 6033, 6025, 6041],
};

function drawHazards(world: World, sprite: Sprite) {
  const { bat, tire } = world.hazards;
  if (bat) sprite(2500 + (Math.floor(world.tick / 3) % 6), bat.x, bat.y);
  if (tire) sprite(128 + (Math.floor(world.tick / 2) % 12), tire.x, tire.y);
  for (const gem of world.pickups) {
    sprite(700 + gem.type - 11, (gem.column + 0.5) * TILE_WIDTH, gem.y, true);
  }
  for (const bomb of world.explosions) {
    const x = bomb.column * TILE_WIDTH,
      y = bomb.row * TILE_HEIGHT;
    if (bomb.age < 32) sprite(200 + Math.floor(bomb.age / 4), x, y);
    else sprite(208 + bomb.age - 32, x - 10, y - 18);
  }
}

function drawRuler(
  world: World,
  enemy: Enemy,
  phase: number,
  pose: number,
  sprite: Sprite,
) {
  const state = enemy.ruler;
  if (state) {
    for (const shot of state.shots) {
      const spriteId =
        shot.kind === "fire"
          ? 970 + (phase % 4)
          : 950 + (phase % 4) + (shot.vx < 0 ? 4 : 0);
      sprite(spriteId, shot.x, shot.y, true);
    }
  }
  if (state?.flash) {
    const progress = state.flash > 9 ? 18 - state.flash : state.flash - 1;
    sprite(3120 + Math.min(7, progress), enemy.x, enemy.y, true);
  } else if (!state?.guard || world.tick % 4 < 2)
    boss(sprite, enemy, enemy.type, pose);
}

function drawEnemies(
  world: World,
  level: Level,
  phase: number,
  sprite: Sprite,
) {
  for (const enemy of world.enemies) {
    const frames = pestFrames[enemy.type];
    const pose = (phase + Math.max(0, enemy.id)) % 8;
    if (frames) {
      const base = enemy.kicked
        ? frames[3]
        : enemy.stun
          ? frames[2]
          : frames[enemy.facing > 0 ? 0 : 1];
      const shake =
        enemy.stun > 0 &&
        enemy.stun <= 250 &&
        !enemy.kicked &&
        world.tick % 4 < 2
          ? 1
          : 0;
      sprite(base + pose, enemy.x + shake, enemy.y, true);
    } else if (level.boss && enemy.id === -1) {
      drawRuler(world, enemy, phase, pose, sprite);
    }
  }
}
function drawPlayers(world: World, phase: number, sprite: Sprite) {
  for (const player of world.players) {
    if (
      player.lives <= 0 ||
      (player.invincible && Math.floor(world.tick / 3) % 2)
    )
      continue;
    if (player.respawn === "climbing") {
      sprite(
        (player.slot === 0 ? 4500 : 4510) + phase,
        player.x,
        player.y,
        true,
      );
      continue;
    }
    const base =
      (player.slot === 0 ? 800 : 900) + (player.facing === -1 ? 20 : 0);
    const pose = !player.grounded ? 3 : player.vx !== 0 ? phase : 0;
    sprite(base + pose, player.x, player.y, true);
  }
}

function boss(sprite: Sprite, enemy: Enemy, id: number, pose: number) {
  if (id === 3500) {
    // SynchAnims applies a separate pair of offsets to the torso and tail for every head pose.
    const ys = [-3, -3, -3, -3, -4, 0, -4, 3, -4, -4, -3, -1, -3, 0, -4, 2];
    const leftOffsets = [
      67, 150, 75, 141, 78, 128, 73, 138, 66, 150, 76, 139, 78, 128, 73, 138,
    ];
    const rightOffsets = [
      -83, -133, -66, -125, -50, -122, -65, -127, -84, -134, -63, -124, -50,
      -122, -65, -127,
    ];
    const left = enemy.facing === -1;
    const head = (left ? 3500 : 3552) + 3 * pose,
      stride = left ? 1 : -1;
    const x = left ? enemy.x - 100 : enemy.x + 100 - spriteFrame(head)!.width;
    const y = enemy.y - 56,
      offsets = left ? leftOffsets : rightOffsets;
    sprite(head, x, y);
    sprite(head + stride, x + offsets[2 * pose]!, y + ys[2 * pose]!);
    sprite(
      head + 2 * stride,
      x + offsets[2 * pose + 1]!,
      y + ys[2 * pose + 1]!,
    );
  } else {
    const facing = enemy.facing === -1 && id === 3000 ? 8 : 0;
    sprite(id + facing + pose, enemy.x, enemy.y, true);
  }
}

export function drawActors(world: World, level: Level, sprite: Sprite) {
  const phase = Math.floor(world.tick / 4) % 8;
  drawHazards(world, sprite);
  drawEnemies(world, level, phase, sprite);
  drawPlayers(world, phase, sprite);
}
