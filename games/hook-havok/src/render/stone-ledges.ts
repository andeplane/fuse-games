import { PLATFORMS } from "./showcase-timeline.js";
import type { WorldView } from "../engine/view.js";
import Phaser from "phaser";
import type { Crop } from "./assets.js";
import { keelTexture } from "./light.js";
import { dressPlatform } from "./art.js";
import { dressShrine, shrineLedge, type ShrineDressing } from "./shrine.js";
interface Ledge {
  x: number;
  y: number;
  width: number;
  height: number;
  index: number;
  shrine: boolean;
}
interface Scenery {
  scene: Phaser.Scene;
  terrain: Phaser.GameObjects.Container;
  glows: Phaser.GameObjects.Image[];
  shrineFrames: Crop[];
  shrineDressing: ShrineDressing[];
}
function addLedge(
  { scene, terrain, shrineFrames, shrineDressing }: Scenery,
  { shrine, x, y, width, height, index }: Ledge,
) {
  const variant = [0, 4, 6, 8, 10, 11].includes(index) ? 1 : 0;
  const stone = shrine
    ? shrineLedge(scene, shrineFrames[variant]!, variant, width, height)
    : "ledge";
  const keel = keelTexture(scene, x, y, width, height, index);
  terrain.add(
    scene.add
      .image(keel.x, keel.y, keel.key)
      .setOrigin(0)
      .setDisplaySize(keel.width, keel.height),
  );
  terrain.add(
    scene.add
      .image(x + 3, y + 7, stone, shrine ? undefined : "0")
      .setOrigin(0)
      .setDisplaySize(width, height)
      .setTint(0x101421)
      .setAlpha(0.55),
  );
  terrain.add(
    scene.add
      .image(x, y, stone, shrine ? undefined : "0")
      .setName("platform")
      .setOrigin(0)
      .setDisplaySize(width, height)
      .setTint(shrine ? 0xffffff : 0xc6c5d7),
  );
  const dressing = scene.add.graphics();
  terrain.add(dressing);
  if (shrine)
    shrineDressing.push(
      dressShrine(
        scene,
        terrain,
        shrineFrames,
        { x, y, width, height },
        [5, 6, 7, 9, 11, 12, 13].includes(index),
        [2, 6, 9].includes(index)
          ? [27, width - 27]
          : index % 3 === 0
            ? []
            : [index % 2 ? 27 : width - 27],
      ),
    );
  else dressPlatform(dressing, x, y, width, index);
}
function addLantern(
  { scene, terrain, glows }: Scenery,
  lantern: Crop,
  { x, y, width, height }: Ledge,
) {
  const lx = x + width - 42,
    ly = y + height + 8;
  terrain.add(
    scene.add
      .line(0, 0, lx, y + 10, lx, ly, 0x4b3b30)
      .setOrigin(0)
      .setLineWidth(2),
  );
  glows.push(
    scene.add
      .image(lx, ly + 16, "warm")
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDisplaySize(125, 155)
      .setAlpha(0.65),
  );
  terrain.add(glows[glows.length - 1]!);
  terrain.add(
    scene.add
      .image(lx, ly, "lantern", "0")
      .setOrigin(0.5, 0)
      .setDisplaySize((38 * lantern.width) / lantern.height, 38),
  );
}

export function addStoneLedges(
  scenery: Scenery,
  world: WorldView | undefined,
  lantern: Crop,
  cathedral: boolean,
) {
  const lanternSlots = cathedral ? [5, 7, 8, 10, 13] : [0, 2, 4, 5, 6];
  for (const [index, [x, y, width, height]] of (
    world?.platforms ?? PLATFORMS
  ).entries()) {
    const ledge = {
      index,
      x,
      y,
      width,
      height: height * 2.3,
      shrine: cathedral,
    };
    addLedge(scenery, ledge);
    if (lanternSlots.includes(index)) addLantern(scenery, lantern, ledge);
  }
}
