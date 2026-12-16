import { assetUrl } from "../asset-url.js";
import type Phaser from "phaser";
import { themes } from "../themes.js";
import { AVATAR_ATLAS } from "../avatar-atlas.js";
import { obstacleArtSources, obstacleTextureKey } from "../arena-maps.js";
import { PICKUP_TYPES } from "../../engine/view-kit.js";

export function loadArenaArt(load: Phaser.Loader.LoaderPlugin) {
  load.image("avatars", assetUrl(AVATAR_ATLAS.url));
  for (const art of obstacleArtSources())
    load.image(obstacleTextureKey(art), assetUrl(art.file));
  for (const theme of Object.values(themes)) {
    load.svg(`${theme.id}:rider`, assetUrl(theme.sprites.rider), {
      width: 64,
      height: 64,
    });
    load.svg(`${theme.id}:bomb`, assetUrl(theme.sprites.bomb), {
      width: 128,
      height: 128,
    });
    for (const type of PICKUP_TYPES)
      load.svg(
        `${theme.id}:${type}`,
        assetUrl(`/themes/${theme.id}/pickup-${type}.svg`),
        { width: 128, height: 128 },
      );
  }
}
export function makeArenaArt(scene: Phaser.Scene) {
  const g = scene.make.graphics({ x: 0, y: 0 });
  g.fillStyle(0xffffff).fillRect(0, 0, 4, 4).generateTexture("spark", 4, 4);
  g.clear();
  g.fillStyle(0x49e062)
    .fillCircle(20, 20, 15)
    .lineStyle(3, 0xe0ffcc)
    .strokeCircle(20, 20, 15)
    .lineStyle(2, 0x14762f)
    .strokeCircle(20, 20, 8);
  g.generateTexture("shell", 40, 40);
  g.destroy();
  if (scene.textures.exists("avatars")) {
    const texture = scene.textures.get("avatars");
    const source = texture.getSourceImage();
    const { columns, rows, frames } = AVATAR_ATLAS;
    frames.forEach((id, index) =>
      texture.add(
        id,
        0,
        ((index % columns) * source.width) / columns,
        (Math.floor(index / columns) * source.height) / rows,
        source.width / columns,
        source.height / rows,
      ),
    );
  }
}
