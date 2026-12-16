import type { RoundView } from "../engine/view.js";
import { DIVE_STREAM, diveStream, type EffectPool } from "./particles.js";
import type { Sprites } from "./textures.js";

/** A running unit kicks up dust at most this often, in seconds. */
const RUN_DUST_SECONDS = 0.35;

/** Dust is the colour of the stone it comes off. */
const DUST = "#b9a4ff";

interface AmbientFrame {
  dt: number;
  now: number;
}
/** Ambient particles advance on the display clock independently of the simulation step. */
export class AmbientEffects {
  constructor(private readonly pool: EffectPool) {}
  private runDust: number[] = [];
  private spray = 0;
  private sparkle = 0;

  reset(): void {
    this.runDust = [];
  }
  advance(view: RoundView, sprites: Sprites, { dt, now }: AmbientFrame): void {
    this.spray += dt * DIVE_STREAM.rate;
    const specks = Math.floor(this.spray);
    this.spray -= specks;

    this.emitTrails(view, sprites, { specks, now });
    this.sparkle += dt * 40;
    const drops = Math.floor(this.sparkle);
    this.sparkle -= drops;
    if (drops === 0) return;

    this.emitGateSparks(view, sprites, drops);
  }
  private emitTrails(
    view: RoundView,
    sprites: Sprites,
    { specks, now }: { specks: number; now: number },
  ): void {
    for (const unit of view.units) {
      if (unit.dead) continue;
      // A dive streams specks that drift up behind it.
      if (unit.diving && specks > 0)
        this.pool.push(
          diveStream(
            unit.x,
            unit.y,
            sprites.sizes[unit.kind],
            specks,
            Math.random,
          ),
        );
      // Feet on the ground and moving: a little dust now and then.
      if (
        unit.grounded &&
        unit.moving &&
        !unit.riding &&
        !unit.eaten &&
        now - (this.runDust[unit.slot] ?? -9) >= RUN_DUST_SECONDS
      ) {
        this.runDust[unit.slot] = now;
        this.pool.push([
          {
            x: unit.x - unit.facing * 3,
            y: unit.y - 1,
            vx: -unit.facing * 8,
            vy: -10,
            age: 0,
            life: 0.3,
            color: DUST,
            size: 1,
            gravity: 30,
          },
        ]);
      }
    }
  }
  private emitGateSparks(
    view: RoundView,
    sprites: Sprites,
    drops: number,
  ): void {
    for (const gate of view.gates) {
      const user = view.units[gate.user];
      if (!user) continue;
      const ramp = sprites.ramp(user.team);
      // Sparks climb the arch faster as the transformation nears its end.
      for (let i = 0; i < drops; i += 1)
        if (Math.random() < 0.35 + gate.progress * 0.6)
          this.pool.push([
            {
              x: gate.x + (Math.random() - 0.5) * sprites.sizes.worker,
              y: gate.y - 2 - Math.random() * (sprites.sizes.gate / 4),
              vx: (Math.random() - 0.5) * 8,
              vy: -30 - gate.progress * 50 - Math.random() * 20,
              age: 0,
              life: 0.45 + Math.random() * 0.3,
              color: Math.random() < 0.4 ? "#ffffff" : (ramp[3] ?? "#fff"),
              size: 1,
              gravity: -20,
            },
          ]);
    }
  }
}
