import type { WorldView } from "../engine/view.js";
import {
  VIEW_W,
  sawY,
  segmentsNear,
  terrain,
  COL,
  COLUMNS,
  type PickupKind,
  type Platform,
  type Saw,
} from "../engine/view-kit.js";
import { noise } from "./backdrop.js";
import { PICKUP_COLORS, hexA } from "./palette.js";
import {
  droneSprite,
  pickupSprite,
  sawSprite,
  type MakeSurface,
  type Paint,
  type Sprite,
} from "./sprites.js";

function drawPlatform(g: Paint, p: Platform, x: number, time: number) {
  g.beginPath();
  g.moveTo(x, p.y + 5);
  g.lineTo(x + 5, p.y);
  g.lineTo(x + p.w - 5, p.y);
  g.lineTo(x + p.w, p.y + 5);
  g.lineTo(x + p.w - 2, p.y + p.h * 0.6);
  const teeth = Math.max(3, Math.round(p.w / 16));
  for (let i = 1; i < teeth; i++) {
    const tx = x + p.w - (i / teeth) * p.w,
      drop = noise(p.x, i) * 9;
    g.lineTo(tx, p.y + p.h + drop - 2);
  }
  g.lineTo(x + 2, p.y + p.h * 0.6);
  g.closePath();
  const rock = g.createLinearGradient(0, p.y, 0, p.y + p.h + 8);
  rock.addColorStop(0, "#2a3368");
  rock.addColorStop(0.4, "#161b44");
  rock.addColorStop(1, "#080a22");
  g.fillStyle = rock;
  g.fill();
  g.strokeStyle = "#0a0c20";
  g.lineWidth = 2;
  g.stroke();
  // The landing pad: a lit steel plate says you can set down here.
  g.fillStyle = "#34478f";
  g.fillRect(x + 6, p.y - 3, p.w - 12, 5);
  g.save();
  g.shadowColor = "#7fb2ff";
  g.shadowBlur = 8;
  g.fillStyle = "#b8d2ff";
  g.fillRect(x + 6, p.y - 3, p.w - 12, 1.5);
  g.restore();
  for (let lx = x + 10; lx < x + p.w - 6; lx += 28) {
    const on = (Math.floor(time * 2 + lx * 0.05) & 1) === 0;
    g.fillStyle = on ? "#ffc46a" : "#8a5a22";
    g.beginPath();
    g.arc(lx, p.y + 6, 2, 0, Math.PI * 2);
    g.fill();
  }
}
export function drawPlatforms(g: Paint, world: WorldView, time: number): void {
  for (const part of segmentsNear(
    world.seed,
    world.camX - 60,
    world.camX + VIEW_W + 60,
  ))
    for (const p of part.platforms) {
      const x = p.x - world.camX;
      if (x > VIEW_W + 10 || x + p.w < -10) continue;

      drawPlatform(g, p, x, time);
    }
}
type SawField = {
  g: Paint;
  world: WorldView;
  time: number;
  top: Int16Array;
  bottom: Int16Array;
  sawFor: (r: number) => Sprite;
};
const edgeAt = (edge: Int16Array, x: number) => {
  const c = Math.max(0, Math.min(COLUMNS - 2, Math.floor(x / COL))),
    f = (x - c * COL) / COL;
  return edge[c]! + (edge[c + 1]! - edge[c]!) * f;
};

function drawSaw({ g, world, time, top, bottom, sawFor }: SawField, saw: Saw) {
  const x = saw.x - world.camX;
  if (x < -60 || x > VIEW_W + 60) return;
  const y = sawY(saw, Math.floor(world.step)),
    ceiling = edgeAt(top, saw.x),
    floor = edgeAt(bottom, saw.x);
  g.strokeStyle = "#1c2552";
  g.lineWidth = 4;
  g.beginPath();
  if (saw.amp) {
    g.moveTo(x, saw.y - saw.amp - saw.r);
    g.lineTo(x, saw.y + saw.amp + saw.r);
  } else if (y - ceiling < floor - y) {
    g.moveTo(x, ceiling);
    g.lineTo(x, y);
  } else {
    g.moveTo(x, floor);
    g.lineTo(x, y);
  }
  g.stroke();
  const s = sawFor(saw.r);
  g.save();
  g.translate(x, y);
  g.rotate(world.step * 0.3);
  g.drawImage(s.surface, -s.ox, -s.oy, s.width, s.height);
  g.restore();
  const pulse = 0.7 + 0.3 * Math.sin(time * 6 + saw.x);
  const eye = g.createRadialGradient(x, y, 0, x, y, saw.r * 0.55);
  eye.addColorStop(0, `rgba(255,220,220,${pulse})`);
  eye.addColorStop(0.3, `rgba(255,40,60,${pulse})`);
  eye.addColorStop(1, "rgba(255,40,60,0)");
  g.fillStyle = eye;
  g.beginPath();
  g.arc(x, y, saw.r * 0.55, 0, Math.PI * 2);
  g.fill();
}
function drawDrone(
  g: Paint,
  d: WorldView["drones"][number],
  drone: Sprite,
  x: number,
  time: number,
) {
  g.save();
  g.translate(x, d.y);
  g.rotate(Math.sin(time * 2 + d.id) * 0.06);
  g.drawImage(drone.surface, -drone.ox, -drone.oy, drone.width, drone.height);
  const spin = time * 40 + d.id;
  g.strokeStyle = "rgba(255,200,200,0.8)";
  g.lineWidth = 2;
  for (const phase of [0, Math.PI / 2]) {
    const reach = 26 * Math.cos(spin + phase);
    g.beginPath();
    g.moveTo(-reach, -16);
    g.lineTo(reach, -16);
    g.stroke();
  }
  // The eye: brighter, then blazing while it charges a shot.
  const charge = d.charge > 0 ? 1 - d.charge / 36 : 0,
    radius = 4 + charge * 7;
  const eye = g.createRadialGradient(-10, -2, 0, -10, -2, radius * 2.4);
  eye.addColorStop(0, "#ffffff");
  eye.addColorStop(0.25, "#ff3040");
  eye.addColorStop(1, "rgba(255,30,50,0)");
  g.fillStyle = eye;
  g.beginPath();
  g.arc(-10, -2, radius * 2.4, 0, Math.PI * 2);
  g.fill();
  for (let hp = 0; hp < d.hp; hp++) {
    g.fillStyle = "#ff5a6a";
    g.fillRect(-9 + hp * 7, 16, 5, 2);
  }
  g.restore();
}

export function createSceneObjects(make: MakeSurface) {
  const saws = new Map<number, Sprite>(),
    pickups = new Map<PickupKind, Sprite>();
  let drone: Sprite | undefined;
  const sawFor = (r: number) => {
    let s = saws.get(r);
    if (!s) saws.set(r, (s = sawSprite(make, r)));
    return s;
  };
  const pickupFor = (kind: PickupKind) => {
    let s = pickups.get(kind);
    if (!s) pickups.set(kind, (s = pickupSprite(make, kind)));
    return s;
  };

  function drawSaws(g: Paint, world: WorldView, time: number): void {
    const { top, bottom } = terrain(world.seed);

    const field = { g, world, time, top, bottom, sawFor };
    for (const part of segmentsNear(
      world.seed,
      world.camX - 60,
      world.camX + VIEW_W + 60,
    ))
      for (const saw of part.saws) {
        drawSaw(field, saw);
      }
  }

  function drawPickups(g: Paint, world: WorldView, time: number): void {
    for (const p of world.pickups) {
      const x = p.x - world.camX;
      if (x < -30 || x > VIEW_W + 30) continue;
      const bob = Math.sin(time * 3 + p.id) * 3,
        s = pickupFor(p.kind);
      const halo = g.createRadialGradient(x, p.y + bob, 4, x, p.y + bob, 30);
      halo.addColorStop(0, hexA(PICKUP_COLORS[p.kind], 0.35));
      halo.addColorStop(1, hexA(PICKUP_COLORS[p.kind], 0));
      g.fillStyle = halo;
      g.fillRect(x - 30, p.y + bob - 30, 60, 60);
      g.drawImage(s.surface, x - s.ox, p.y + bob - s.oy, s.width, s.height);
    }
  }

  function drawDrones(g: Paint, world: WorldView, time: number): void {
    drone ??= droneSprite(make);
    for (const d of world.drones) {
      const x = d.x - world.camX;
      if (x < -50 || x > VIEW_W + 50) continue;

      drawDrone(g, d, drone, x, time);
    }
  }

  return { drawSaws, drawPickups, drawDrones };
}
