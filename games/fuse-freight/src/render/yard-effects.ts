import type { FxView, TrainView, WorldView } from "../engine/view.js";
import { DOCKS_PX, FX_LIFE } from "../engine/view-kit.js";
import { DEPOT, seatColor } from "./palette.js";
import { angleOf } from "./train-painter.js";
import { createParticles } from "./particles.js";
import type { Sprites, Paint } from "./sprites.js";
/**
 * What an effect is, for drawing and sounding it once: its kind, seat, moment and place, not its id. A rollback that
 * changes an earlier outcome renumbers every later effect, and the same cut must not spark twice for it.
 */
export const effectKey = (fx: {
  kind: string;
  slot: number;
  at: number;
  x: number;
  y: number;
}): string =>
  `${fx.kind}:${fx.slot}:${Math.floor(fx.at / 6)}:${Math.round(fx.x / 16)}:${Math.round(fx.y / 16)}`;

export function createYardEffects(g: Paint, sprites: Sprites) {
  let shake = 0;
  const particles = createParticles(g);
  const { tick, clear, draw } = particles;
  const { remember, resetHistory, deliver } = deliveryEffects(
    particles,
    sprites,
  );
  const steam = steamTrail(particles);
  const spawn = cuePlayer(particles, deliver, (strength) => {
    shake = Math.max(shake, strength);
  });
  const seen = new Set<string>();

  function reset(world: WorldView): void {
    seen.clear();
    clear();
    resetHistory();
    for (const fx of world.fx) seen.add(effectKey(fx));
  }
  function emit(world: WorldView, reduced: boolean): void {
    for (const fx of world.fx) {
      const key = effectKey(fx);
      if (seen.has(key) || world.step - fx.at > FX_LIFE) continue;
      seen.add(key);
      spawn(fx, world, reduced);
    }
    if (seen.size > 3000) seen.clear();
  }
  function shakeCamera(): void {
    if (shake > 0.2) {
      g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      shake *= 0.86;
    } else shake = 0;
  }
  return { reset, emit, tick, steam, shakeCamera, draw, remember };
}

type ParticleSet = ReturnType<typeof createParticles>;

function deliveryEffects(
  { add, burst, ring, text }: ParticleSet,
  sprites: Sprites,
) {
  const lastWagons = new Map<
    string,
    { x: number; y: number; hx: number; hy: number; kind: number }[]
  >();
  function deliver(
    fx: FxView,
    world: WorldView,
    { color, reduced }: { color: string; reduced: boolean },
  ): void {
    const dock = DOCKS_PX[fx.other] ?? DOCKS_PX[0]!,
      tx = fx.other === 0 ? dock.left + 10 : dock.right - 10,
      ty = (dock.top + dock.bottom) / 2;
    const train = world.trains.find((t) => t.slot === fx.slot);
    const ghosts = train ? (lastWagons.get(train.id) ?? []) : [];
    ghosts.forEach((wagon, index) =>
      add({
        x: wagon.x,
        y: wagon.y,
        vx: 0,
        vy: 0,
        life: 0.45 + index * 0.06,
        max: 0.45 + index * 0.06,
        size: 1,
        grow: 0,
        color,
        kind: "ghost",
        sprite: sprites.wagon(fx.slot, wagon.kind),
        angle: angleOf(wagon.hx, wagon.hy),
        tx,
        ty,
      }),
    );
    ring(tx, ty, color, 14, 0.7);
    burst(tx, ty, DEPOT.brassLight, reduced ? 12 : 30, 160, "dot", 0.9);
    burst(tx, ty, color, 14, 110, "shard", 0.8);
    text(
      (dock.left + dock.right) / 2,
      dock.top - 34,
      `+${fx.data}`,
      color,
      fx.data >= 5 ? 20 : 15,
      1.6,
    );
  }
  function remember(world: WorldView): void {
    for (const train of world.trains) lastWagons.set(train.id, train.wagons);
  }

  return { deliver, remember, resetHistory: () => lastWagons.clear() };
}
function cuePlayer(
  { add, burst, ring, text }: ParticleSet,
  deliver: ReturnType<typeof deliveryEffects>["deliver"],
  rattle: (strength: number) => void,
) {
  function spawn(fx: FxView, world: WorldView, reduced: boolean): void {
    const color = fx.slot >= 0 ? seatColor(fx.slot) : DEPOT.lamp;
    switch (fx.kind) {
      case "collect":
        ring(fx.x, fx.y, color, 6);
        burst(fx.x, fx.y, DEPOT.brassLight, 8, 70);
        text(fx.x, fx.y - 12, "+1", color, 9, 0.8);
        break;
      case "cut": {
        burst(fx.x, fx.y, "#fff3b0", reduced ? 10 : 22, 190, "shard", 0.55);
        burst(fx.x, fx.y, "#ffb13b", 10, 120, "dot", 0.5);
        ring(fx.x, fx.y, color, 8, 0.5);
        text(
          fx.x,
          fx.y - 16,
          fx.data > 1 ? `CUT ×${fx.data}!` : "CUT!",
          color,
          11,
          1.2,
        );
        if (!reduced) rattle(5);
        break;
      }
      case "deliver": {
        deliver(fx, world, { color, reduced });
        break;
      }
      case "bump":
        burst(fx.x, fx.y, "#e8ecff", 8, 90, "shard", 0.35);
        ring(fx.x, fx.y, "#e8ecff", 5, 0.3);
        if (!reduced) rattle(2.5);
        break;
      case "wall":
        for (let i = 0; i < 5; i++)
          add({
            x: fx.x,
            y: fx.y,
            vx: (Math.random() - 0.5) * 40,
            vy: (Math.random() - 0.5) * 40,
            life: 0.6,
            max: 0.6,
            size: 3,
            grow: 10,
            color: "rgba(180,170,160,0.35)",
            kind: "puff",
          });
        break;
      case "spawn":
        ring(fx.x, fx.y, DEPOT.brassLight, 5, 0.5);
        break;
      case "scrap":
        burst(fx.x, fx.y, "#8f96a8", 10, 90, "shard", 0.6);
        break;
    }
  }

  return spawn;
}
function steamTrail({ add }: ParticleSet) {
  const puffAt = new Map<string, number>();

  function steam(
    train: TrainView,
    now: number,
    reduced: boolean,
    moving: boolean,
  ): void {
    const next = puffAt.get(train.id) ?? 0;
    if (now < next) return;
    puffAt.set(train.id, now + (reduced ? 320 : moving ? 120 : 380));
    const cx = train.x + train.hx * 11.4,
      cy = train.y + train.hy * 11.4;
    add({
      x: cx,
      y: cy,
      vx: -train.hx * 14 + (Math.random() - 0.5) * 8,
      vy: -train.hy * 14 - 6 + (Math.random() - 0.5) * 8,
      life: 1.1,
      max: 1.1,
      size: 2.5,
      grow: 7,
      color: DEPOT.steam,
      kind: "puff",
    });
  }

  return steam;
}
