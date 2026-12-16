import type Phaser from "phaser";
import type { WorldView } from "../engine/view.js";
import type { WorldEffects } from "./world-effects.js";
import type { Neon } from "./neon.js";
import type { Playback } from "./scene.js";
import {
  wholeArena,
  followKeepers,
  easeFrame,
  VIEW_WIDTH,
  VIEW_HEIGHT,
} from "./camera.js";

interface Layers {
  background?: Phaser.GameObjects.Image;
  tint?: Phaser.GameObjects.Rectangle;
  neon?: Neon;
  worldEffects?: WorldEffects;
  playback: Playback;
  cameras: Phaser.Cameras.Scene2D.CameraManager;
}
/**
 * Fit the whole arena, or with "Follow keepers" frame the living ones,
 * easing towards it; the 10D zoom punch rides on top. Cosmetic only.
 */
export function frameCamera(
  { background, tint, neon, worldEffects, playback, cameras }: Layers,
  world: WorldView | undefined,
  points: { x: number; y: number }[],
): void {
  const size = world?.size ?? { width: 1600, height: 900 },
    target =
      playback.follow && world
        ? followKeepers(size, points, undefined, playback.viewport)
        : wholeArena(size, playback.viewport),
    dt =
      playback.viewAt < 0
        ? 1000
        : Math.max(0, playback.elapsed - playback.viewAt),
    jump =
      Math.abs(target.zoom - playback.view.zoom) > 0.5 ||
      world?.map !== playback.host.dataset.cameraMap;
  playback.viewAt = playback.elapsed;
  // A map change snaps; otherwise ease with a ~0.25 s time constant.
  playback.view = jump
    ? target
    : easeFrame(playback.view, target, 1 - Math.exp(-dt / 250));
  playback.host.dataset.cameraMap = world?.map ?? "";
  const camera = cameras.main;
  playback.renderedZoom =
    playback.view.zoom *
    (1 + (worldEffects?.juice.punch(playback.elapsed) ?? 0));
  const resized = playback.viewport.width !== VIEW_WIDTH;
  // Extend the belfry artwork past the map edges on very wide displays.
  const backdropScale = resized
    ? Math.max(
        1,
        playback.viewport.width / VIEW_WIDTH / playback.renderedZoom,
        playback.viewport.height / VIEW_HEIGHT / playback.renderedZoom,
      )
    : 1;
  const backdropX = resized ? playback.view.x : VIEW_WIDTH / 2;
  const backdropY = resized ? playback.view.y : VIEW_HEIGHT / 2;
  background
    ?.setPosition(backdropX, backdropY)
    .setDisplaySize(VIEW_WIDTH * backdropScale, VIEW_HEIGHT * backdropScale);
  tint
    ?.setPosition(backdropX, backdropY)
    .setDisplaySize(VIEW_WIDTH * backdropScale, VIEW_HEIGHT * backdropScale);
  const neonScale = resized
    ? Math.max(
        1,
        playback.viewport.width / size.width / playback.renderedZoom,
        playback.viewport.height / size.height / playback.renderedZoom,
      )
    : 1;
  neon?.frameBackdrop(
    resized ? playback.view.x : size.width / 2,
    resized ? playback.view.y : size.height / 2,
    size.width * neonScale,
    size.height * neonScale,
  );
  camera
    .setZoom(playback.res * playback.renderedZoom)
    .centerOn(playback.view.x, playback.view.y);
  playback.host.dataset.camera = JSON.stringify({
    x: Math.round(playback.view.x),
    y: Math.round(playback.view.y),
    zoom: Math.round(playback.view.zoom * 1000) / 1000,
    follow: playback.follow,
  });
}
