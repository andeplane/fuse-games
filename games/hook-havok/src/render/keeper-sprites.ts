import Phaser from "phaser";
import type { Crop } from "./assets.js";
import type { KeeperPose } from "./keeper-pose.js";
import { paintBurst, paintCrest, paintTether, paintSpikes } from "./art.js";
import { paintKeeperPower, POWER_ICON_RISE, POWER_STYLE } from "./power-ups.js";
import type { Juice } from "./juice.js";
import type { Playback } from "./scene.js";
import type { WorldView } from "../engine/view.js";
import { Feedback } from "./feedback.js";
import { KEEPER_COLORS, keeperColor } from "./identity.js";

import { createEchoes, paintEchoes } from "./echoes.js";

type Keeper = WorldView["keepers"][number];
export type Peer = {
  actor: Phaser.GameObjects.Image;
  crest: Phaser.GameObjects.Graphics;
  tether: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  feedback: Feedback;
  echoes: Phaser.GameObjects.Image[];
  motion: string;
  slot: number;
};
type Peers = Map<string, Peer>;
type Graphics = Phaser.GameObjects.Graphics;
export interface Sprites {
  frames: Crop[];
  runFrames: Crop[];
  actorScale: number;
  runScale: number;
  echoes: Phaser.GameObjects.Image[];
  crestSlot: number;
  crest?: Graphics;
  juice?: Juice;
  peers: Peers;
  effects: Graphics;
}
/** A hit victim flashes white for a frame or two, otherwise wears their colour. */
function tintKeeper(
  actor: Phaser.GameObjects.Image,
  color: number,
  flash: boolean,
): void {
  actor.setTint(flash ? 0xffffff : color);
  actor.tintMode = flash ? Phaser.TintModes.FILL : Phaser.TintModes.MULTIPLY;
}

export function paintLocal(
  sprites: Sprites,
  actor: Phaser.GameObjects.Image,
  world: WorldView | undefined,
  { pose, motion, focused, slot, color }: KeeperPose,
  { elapsed, reduced }: Playback,
) {
  const frame = (
      motion?.texture === "run" ? sprites.runFrames : sprites.frames
    )[pose.frame]!,
    scale = motion?.texture === "run" ? sprites.runScale : sprites.actorScale;
  actor
    .setTexture(motion?.texture ?? "actor", String(pose.frame))
    .setOrigin(frame.pivot, 1)
    .setPosition(pose.x, pose.feet)
    .setScale(scale * (motion?.scaleX ?? 1), scale * pose.scaleY)
    .setRotation(motion?.rotation ?? 0)
    .setFlipX(world?.facing === -1)
    .setAlpha(pose.alpha);
  tintKeeper(actor, color, !!sprites.juice?.flashing(focused ?? "", elapsed));
  paintEchoes(sprites.echoes, actor, world, reduced.matches);
  if (sprites.crest) {
    if (sprites.crestSlot !== slot) {
      paintCrest(sprites.crest, slot, color);
      sprites.crestSlot = slot;
    }
    sprites.crest
      .setPosition(pose.x, pose.feet)
      .setScale((world?.facing ?? 1) * (motion?.scaleX ?? 1), pose.scaleY)
      .setRotation(motion?.rotation ?? 0)
      .setAlpha(pose.alpha);
  }
}
function removeMissing(peers: Peers, world: WorldView) {
  for (const [id, peer] of peers)
    if (!world.keepers.some((k) => k.id === id)) {
      peer.actor.destroy();
      peer.crest.destroy();
      peer.tether.destroy();
      peer.label.destroy();
      peer.echoes.forEach((echo) => echo.destroy());
      peers.delete(id);
    }
}
function getPeer(
  peers: Peers,
  scene: Phaser.Scene,
  keeper: Keeper,
  res: number,
) {
  let peer = peers.get(keeper.id);
  if (!peer) {
    peer = {
      feedback: new Feedback(),
      echoes: createEchoes(scene),
      motion: "idle",
      slot: -1,
      actor: scene.add.image(0, 0, "actor", "0").setDepth(12),
      crest: scene.add.graphics().setDepth(11),
      tether: scene.add.graphics().setDepth(10),
      label: scene.add
        .text(0, 0, "", {
          fontFamily: "sans-serif",
          resolution: res,
          fontSize: "18px",
          fontStyle: "bold",
          backgroundColor: "#111520",
          padding: { x: 7, y: 4 },
          stroke: "#101420",
          strokeThickness: 4,
        })
        .setOrigin(0.5, 1)
        .setDepth(15),
    };
    peers.set(keeper.id, peer);
  }

  return peer;
}
function updatePeer(
  sprites: Sprites,
  peer: Peer,
  keeper: Keeper,
  world: WorldView,
  focused: string | undefined,
  { elapsed, reduced }: Playback,
) {
  const body = keeper.body,
    color = KEEPER_COLORS[keeper.slot]!;
  peer.feedback.update(
    {
      ...body,
      hit: world.hit,
      localId: keeper.id,
      keepers: world.keepers,
      contest: world.contest,
      pickupEvents: world.pickupEvents,
      shieldPops: world.shieldPops,
      // A peer body's own lists are empty; its "blasted" cue needs the room's.
      knockouts: world.knockouts,
    },
    elapsed,
  );
  const remotePose = peer.feedback.pose(body, elapsed, reduced.matches);
  peer.motion = remotePose.state;
  const remoteFrame = remotePose.frame;
  const crop = (
    remotePose.texture === "run" ? sprites.runFrames : sprites.frames
  )[remoteFrame]!;
  const remoteScale =
    remotePose.texture === "run" ? sprites.runScale : sprites.actorScale;
  peer.actor
    .setVisible(keeper.id !== focused)
    .setTexture(remotePose.texture, String(remoteFrame))
    .setOrigin(crop.pivot, 1)
    .setPosition(body.x, body.feet)
    .setScale(remoteScale * remotePose.scaleX, remoteScale * remotePose.scaleY)
    .setRotation(remotePose.rotation)
    .setFlipX(body.facing === -1)
    .setAlpha(
      !keeper.connected || !keeper.playing || body.respawn
        ? 0.3
        : remotePose.alpha,
    );
  tintKeeper(peer.actor, color, !!sprites.juice?.flashing(keeper.id, elapsed));
  paintEchoes(peer.echoes, peer.actor, body, reduced.matches);
  if (peer.slot !== keeper.slot) {
    paintCrest(peer.crest, keeper.slot, color);
    peer.slot = keeper.slot;
  }
  peer.crest
    .setVisible(keeper.id !== focused)
    .setPosition(body.x, body.feet)
    .setScale(body.facing * remotePose.scaleX, remotePose.scaleY)
    .setRotation(remotePose.rotation)
    .setAlpha(peer.actor.alpha);
}
function labelPeer(
  peer: Peer,
  keeper: Keeper,
  world: WorldView,
  { view }: Playback,
) {
  const body = keeper.body;
  // One setText per frame: Phaser re-renders a label whose text changes.
  const held = keeper.power.kind
    ? ` · ${POWER_STYLE[keeper.power.kind].short} ${keeper.power.kind === "cluster" ? `×${keeper.power.charges}` : `${keeper.power.seconds}s`}`
    : "";
  peer.label
    .setText(
      `P${keeper.slot + 1}${keeper.id === world.localId ? " · YOU" : ""}${!keeper.playing ? " · WATCHING" : keeper.connected ? "" : " · AWAY"}${held}`,
    )
    .setColor(keeperColor(keeper.slot))
    .setPosition(
      Math.max(85, Math.min(world.size.width - 85, body.x)),
      Math.max(
        35,
        body.feet -
          (keeper.power.kind && !body.respawn ? POWER_ICON_RISE + 16 : 94),
      ),
    )
    .setScale(1 / view.zoom);
}
function paintPeerGear(
  peer: Peer,
  keeper: Keeper,
  focused: string | undefined,
  inkFrame: number,
  { elapsed, reduced }: Playback,
) {
  const body = keeper.body,
    color = KEEPER_COLORS[keeper.slot]!;
  peer.tether.clear();
  if (body.grounded)
    peer.tether
      .fillStyle(0x080d19, peer.actor.alpha * 0.35)
      .fillEllipse(body.x, body.feet + 3, 44, 8);
  peer.tether
    .lineStyle(keeper.spawnGuard ? 3 : 2, color, keeper.connected ? 0.9 : 0.3)
    .strokeEllipse(body.x, body.feet + 2, 36, 9);
  paintKeeperPower(peer.tether, keeper, body, elapsed, reduced.matches);
  if (keeper.id !== focused && body.hook.phase !== "ready") {
    paintTether(peer.tether, {
      sx: body.x,
      sy: body.feet - body.body.height * 0.6,
      x: body.hook.x,
      y: body.hook.y,
      color,
      attached: body.hook.phase === "attached",
      alpha: peer.actor.alpha,
      wave: body.hook.phase === "flying" && !body.wire ? 1 : 0,
      frame: inkFrame,
    });
    paintSpikes(peer.tether, body.wire, color, peer.actor.alpha);
    peer.tether
      .lineStyle(2, 0xffebbd, peer.actor.alpha)
      .strokeCircle(body.hook.x, body.hook.y, 4);
  }
}
export function paintPeers(
  sprites: Sprites,
  scene: Phaser.Scene,
  world: WorldView,
  focused: string | undefined,
  inkFrame: number,
  play: Playback,
) {
  const { elapsed, reduced, res } = play;
  removeMissing(sprites.peers, world);
  for (const keeper of world.keepers) {
    const peer = getPeer(sprites.peers, scene, keeper, res);
    updatePeer(sprites, peer, keeper, world, focused, play);
    labelPeer(peer, keeper, world, play);
    paintPeerGear(peer, keeper, focused, inkFrame, play);
    if (keeper.id !== focused)
      for (const burst of peer.feedback.active())
        if (burst.kind !== "impact" && burst.kind !== "pop")
          paintBurst(sprites.effects, burst, elapsed, reduced.matches);
  }
}
export function reportKeepers(
  host: HTMLElement,
  world: WorldView,
  peers: Peers,
) {
  host.dataset.keepers = JSON.stringify(
    world.keepers.map((k) => ({
      id: k.id,
      slot: k.slot,
      bot: k.bot,
      connected: k.connected,
      hits: k.hits,
      x: k.body.x,
      feet: k.body.feet,
      hook: k.body.hook.phase,
      deaths: k.body.deaths,
      costume: k.slot,
      spawnGuard: k.spawnGuard,
      power: k.power.kind,
      powerLeft: k.power.left,
      charges: k.power.charges,
      airJumps: Number(k.body.airJump) + k.body.bonusJumps,
      dash: k.body.dash,
      respawn: k.body.respawn,
      charge: k.body.charge,
      cooldown: k.cooldown,
      tally: k.tally,
      atlas: peers.get(k.id)?.actor.texture.key,
      frame: peers.get(k.id)?.actor.frame.name,
      motion: peers.get(k.id)?.motion,
      rotation: peers.get(k.id)?.actor.rotation,
      feedback: peers
        .get(k.id)
        ?.feedback.active()
        .map((burst) => burst.kind),
      echoes: peers.get(k.id)?.echoes.filter((echo) => echo.visible).length,
    })),
  );
}
