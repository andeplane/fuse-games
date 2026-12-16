import type Phaser from "phaser";
import { createJuice, type Juice } from "./juice.js";
import { createBombs, type Bombs, type BombKeeper } from "./bombs.js";
import type { Peer } from "./keeper-sprites.js";
import type { KeeperPose } from "./keeper-pose.js";
import type { Playback } from "./scene.js";
import type { Light } from "./light.js";
import type { WorldView } from "../engine/view.js";
import { KEEPER_COLORS } from "./identity.js";

export class WorldEffects {
  readonly juice: Juice;
  private readonly bombs: Bombs;
  private readonly bombRows: BombKeeper[] = [];
  constructor(
    scene: Phaser.Scene,
    private readonly playback: Playback,
    private readonly peers: Map<string, Peer>,
  ) {
    this.juice = createJuice(scene, playback.res);
    this.bombs = createBombs(scene);
  }
  reset() {
    this.bombs.reset();
  }
  destroy() {
    this.juice.destroy();
    this.bombs.destroy();
  }
  /** The bomb layer's keepers, in pooled objects: this runs every frame. */
  private bombKeepers(
    world: WorldView,
    focused: string | undefined,
    pose: { x: number; feet: number; alpha: number },
    own: number,
  ): readonly BombKeeper[] {
    this.bombRows.length = world.keepers.length;
    world.keepers.forEach((k, i) => {
      const mine = k.id === focused,
        entry = (this.bombRows[i] ??= {} as BombKeeper);
      entry.id = k.id;
      entry.x = mine ? pose.x : k.body.x;
      entry.feet = mine ? pose.feet : k.body.feet;
      entry.facing = mine ? world.facing : k.body.facing;
      entry.charge = mine ? world.charge : k.body.charge;
      entry.color = KEEPER_COLORS[k.slot] ?? own;
      entry.alpha = mine
        ? pose.alpha
        : (this.peers.get(k.id)?.actor.alpha ?? 1);
    });
    return this.bombRows;
  }

  paint(world: WorldView, { color: own, focused, pose }: KeeperPose) {
    const { elapsed, reduced, options, feedback } = this.playback;
    const bombFrame = this.bombs.update(
      world,
      elapsed,
      reduced.matches,
      this.bombKeepers(world, focused, pose, own),
      (owner) =>
        KEEPER_COLORS[world.keepers.find((k) => k.id === owner)?.slot ?? 0] ??
        own,
      world.localId
        ? {
            view: world,
            aim: world.charge > 0 ? options.bombAim?.() : undefined,
          }
        : undefined,
    );
    if (!document.hidden)
      for (const cue of bombFrame?.cues ?? []) options.cue?.(cue);
    this.juice.update(
      elapsed,
      [
        ...(bombFrame?.bursts ?? []),
        ...feedback.active().map((burst) => ({
          burst,
          color: own,
          local: burst.kind !== "impact" || burst.target === focused,
        })),
        ...world.keepers.flatMap((k) =>
          k.id === focused
            ? []
            : (this.peers.get(k.id)?.feedback.active() ?? [])
                .filter((b) => b.kind !== "impact" && b.kind !== "pop")
                .map((burst) => ({
                  burst,
                  color: KEEPER_COLORS[k.slot] ?? own,
                  local: false,
                })),
        ),
      ],
      world.keepers.map((k) => {
        const mine = k.id === focused,
          body = mine ? world : k.body;
        return {
          id: k.id,
          x: mine ? pose.x : k.body.x,
          y: (mine ? pose.feet : k.body.feet) - 31,
          color: KEEPER_COLORS[k.slot] ?? own,
          swinging:
            body.hook.phase === "attached" &&
            Math.hypot(body.vx, body.vy) > 450,
          alpha: mine ? pose.alpha : 1,
        };
      }),
      reduced.matches,
    );
  }

  paintLight(
    light: Light | undefined,
    world: WorldView | undefined,
    { focused, pose, color }: Pick<KeeperPose, "focused" | "pose" | "color">,
    ambientMotion: boolean,
  ) {
    const { elapsed } = this.playback;
    light?.update(
      elapsed,
      ambientMotion,
      world
        ? world.keepers.map((k) => {
            const own = k.id === focused;
            return {
              x: own ? pose.x : k.body.x,
              y: (own ? pose.feet : k.body.feet) - 34,
              color: KEEPER_COLORS[k.slot] ?? color,
              alpha: k.body.respawn || !k.playing ? 0 : own ? pose.alpha : 1,
            };
          })
        : [{ x: pose.x, y: pose.feet - 34, color, alpha: pose.alpha }],
    );
  }
}
