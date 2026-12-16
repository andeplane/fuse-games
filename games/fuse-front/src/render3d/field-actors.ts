import * as THREE from "three";
import { appendTargetMarkers } from "./field-markers.js";
import {
  SUB,
  TILE_PX,
  type UnitKind,
  type UnitView,
  type HeroView,
  type WorldView,
} from "../engine/view.js";
import { ROUTE_HEX } from "../render/route.js";
import {
  type Overlay,
  type TargetPulse,
  TARGET_HEX,
} from "../render/renderer.js";
import { Scale } from "./instances.js";
import type { Quality } from "./fx.js";
import {
  RING,
  approachAngle,
  bob,
  heroKindOf,
  legSwing,
  recoil,
  treadPhase,
} from "./models.js";
import type { Detail } from "./kit/rig.js";
import { ROBOT_LEGS, detailAt } from "./kit/units.js";
import { HERO_LEGS } from "./kit/heroes.js";
import { standY, type HeightField } from "./terrain.js";
import { type FieldSlots, LOD_KEY } from "./field-slots.js";
import type { Rig } from "./rig.js";

export const TILE = SUB * TILE_PX;
export const TEAM_HEX = [0xd8402a, 0x3a6ae0];
export const NEUTRAL_HEX = 0x9a948a,
  WRECK_HEX = 0x2e2824;
const SELF_HEX = 0xf8d030;
export const rgb = (hex: number) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b] as const;
};
const TEAM_RGB = TEAM_HEX.map(rgb);
const NEUTRAL_RGB = rgb(NEUTRAL_HEX);
export const teamRgb = (team: number) => TEAM_RGB[team] ?? NEUTRAL_RGB;
const TARGET_RGB = rgb(TARGET_HEX);
const ROUTE_RGB = Object.fromEntries(
  Object.entries(ROUTE_HEX).map(([kind, hex]) => [kind, rgb(hex)]),
) as unknown as Record<keyof typeof ROUTE_HEX, readonly number[]>;
const MARKER_COLORS = { target: TARGET_RGB, route: ROUTE_RGB };
const BADGE_RGB = rgb(0xf4f0e0);
const SELF_RGB = rgb(SELF_HEX),
  BAR_BACK = rgb(0x101010),
  [GOOD, FAIR, POOR] = [0x6ad83a, 0xf8d030, 0xe8483c].map(rgb);
/** Turns per millisecond for a tank turret or a turret head swinging onto its aim. */
const SLEW = 0.004;
/** Steps a gun keeps its aim after its last shot. */
const AIM_HOLD = 80;
/** Heroes draw a size up from their models so they stand over the line at the default zoom. */
const HERO_SCALE = 1.45;
/** How many times further from the camera than a unit a building draws its far model. */
const BUILDING_LOD = 1.8;
/** Strategic marker radii per tile of camera distance, so they hold their size on screen at any zoom. */
export const MARK = { unit: 0.0055, hero: 0.012, flag: 0.011 };
/** Units draw a size up too, so each kind reads at the default zoom; the smallest grow most. */
const UNIT_SCALE: Record<UnitKind, number> = { grunt: 1.35, torch: 1.25, lightTank: 1.1, sentry: 1.25 }; // prettier-ignore
const PLAIN = [1, 1, 1] as const;
/** HDR lamp colours by team (mines' blinkers), and the marks SPOTTER puts over a unit, FLARE's beacon and BLITZ's lines. */
const LAMP: readonly (readonly number[])[] = [[4, 1.1, 0.5], [0.6, 1.4, 4.5]]; // prettier-ignore
const SPOT_RGB = [4, 0.7, 0.4] as const,
  FLARE_RGB = [6, 1.2, 0.6] as const,
  BLITZ_RGB = [1.4, 3.6, 5.5] as const,
  SHIELD_RGB = rgb(0x60d0ff);

export interface BuildingNode {
  alive: THREE.Group;
  /** Its near and far meshes (`detailAt`), and which it drew last. */
  lods: Record<Detail, THREE.Mesh[]>;
  detail: Detail;
  ruin: THREE.Group;
  team: THREE.Mesh[];
  pivot?: THREE.Group;
  aims: boolean;
  puffs: THREE.Mesh[];
  height: number;
}

export interface Frame {
  world: WorldView;
  field: HeightField;
  now: number;
  t: number;
  self: number;
  dt: number;
  follow: boolean;
  rig: Rig;
  camera: THREE.Vector3;
  quality: Quality;
  mark: number;
  fade: number;
}

/** Scratch state reused for every pair of legs, just like the instance scales. */
class WalkerPose {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  lift = 0;
  scale = 1;
  moving = false;
  id = 0;
  now = 0;

  /** Keep a walker's last facing through pauses and share the interpolated pose across all its parts. */
  track(
    { world, field, t, now }: Frame,
    body: UnitView | HeroView,
    prev: UnitView | HeroView,
    facing: Map<number, number>,
  ): this {
    const hero = "seat" in body;
    const id = hero ? body.seat : body.id;
    const key = hero ? -1000 - id : id;
    const dx = body.x - prev.x,
      dz = body.y - prev.y;
    this.x = (prev.x + dx * t) / TILE;
    this.z = (prev.y + dz * t) / TILE;
    this.y = standY(world, field, this.x, this.z);
    this.moving = Math.abs(dx) + Math.abs(dz) >= 2;
    if (this.moving) facing.set(key, Math.atan2(dx, dz));
    this.yaw =
      facing.get(key) ?? (body.team === 0 ? Math.PI / 2 : -Math.PI / 2);
    this.scale = hero
      ? HERO_SCALE
      : (body.stunned ? 0.85 : 1) * UNIT_SCALE[body.kind];
    this.lift =
      this.y + bob(this.moving, now, id, !hero && body.kind === "lightTank");
    this.id = id;
    this.now = now;
    return this;
  }

  private readonly size = new Scale();
  constructor(private readonly slots: FieldSlots) {}
  /** A walker's two legs from the `key` slot, hung from its hips and swung while it walks. */
  legs(
    spec: { hip: number; len: number; w: number } | undefined,
    key: string,
    rgb: readonly number[],
  ): void {
    if (!spec) return;
    const { x, lift: y, z, yaw, scale, moving, now, id } = this;
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      w = spec.w * scale,
      len = spec.len * scale;
    for (let side = -1; side <= 1; side += 2) {
      const hx = side * spec.hip * scale;
      this.slots
        .batch(key)
        .push(
          x + hx * c,
          y + len,
          z - hx * s,
          yaw,
          this.size.set(w, len, w),
          rgb,
          legSwing(moving, now, id, side),
        );
    }
  }

  /** BLITZ: two flickering streaks trailing a body at hip height. */
  speedLines(now: number): void {
    const { x, lift: y, z, yaw } = this;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    for (let k = -1; k <= 1; k += 2) {
      const len = 0.3 + 0.2 * Math.abs(Math.sin(now / 60 + k)),
        back = 0.22 + len / 2,
        side = k * 0.1;
      this.slots
        .batch("streak")
        .push(
          x + side * c - s * back,
          y + 0.22 + k * 0.05,
          z - side * s - c * back,
          yaw,
          this.size.set(0.012, 0.012, len),
          BLITZ_RGB,
        );
    }
  }
}
/** Interpolate the visible bodies and append their instances in display order. */
export class FieldActors {
  /** Where each tank and turret head last fired (yaw), and where its gun points now. */
  private readonly aim = new Map<number, number>();
  private readonly aimStep = new Map<number, number>();
  private readonly gunYaw = new Map<number, number>();
  /** When (wall clock) each gun last fired, for its recoil. */
  private readonly fired = new Map<number, number>();
  private readonly tread = [0, 0, 0];
  private readonly lamp = [0, 0, 0];
  // Reused every frame so the hot path allocates nothing once the batches have grown.
  private readonly before = new Map<number, UnitView>();
  private readonly heroBefore = new Map<number, HeroView>();
  private olderSeen: WorldView | undefined;
  private readonly facing = new Map<number, number>();
  /** Each unit's level of detail last frame, for `detailAt`'s band. */
  private readonly lod = new Map<number, Detail>();
  private readonly size = new Scale();
  private readonly pose: WalkerPose;
  private readonly markerBatches;

  constructor(
    private readonly slots: FieldSlots,
    private readonly teamMat: THREE.MeshStandardMaterial[],
    private readonly neutralMat: THREE.MeshStandardMaterial,
  ) {
    this.pose = new WalkerPose(slots);
    this.markerBatches = {
      ring: slots.batch("ring"),
      aimRing: slots.batch("aimRing"),
      aimLine: slots.batch("aimLine"),
    };
  }

  reset(): void {
    this.forget();
    this.before.clear();
    this.heroBefore.clear();
    this.olderSeen = undefined;
  }
  private forget(): void {
    for (const map of [
      this.facing,
      this.lod,
      this.aim,
      this.aimStep,
      this.gunYaw,
      this.fired,
    ])
      map.clear();
  }

  observe(older: WorldView | undefined, world: WorldView): void {
    if (older === this.olderSeen) return;
    this.olderSeen = older;
    this.before.clear();
    this.heroBefore.clear();
    for (const u of older?.units ?? []) this.before.set(u.id, u);
    for (const h of older?.heroes ?? []) this.heroBefore.set(h.seat, h);
    if (this.facing.size > world.units.length * 2 + 64) this.forget();
  }

  shots(world: WorldView, now: number, fresh: boolean): void {
    for (const e of world.events)
      if (e.type === "shot" && e.from.of !== "hero") {
        const key = (e.from.of === "unit" ? 1 : -1) * (e.from.id + 1);
        this.aim.set(key, Math.atan2(e.to.x - e.from.x, e.to.y - e.from.y));
        this.aimStep.set(key, world.step);
        if (fresh) this.fired.set(key, now);
      }
  }

  draw(frame: Frame, overlay: Overlay, targetPulse: TargetPulse): void {
    const { world } = frame;
    for (const u of world.units) this.unit(frame, u);
    this.minesAndShields(frame);
    for (const hero of world.heroes) this.hero(frame, hero);
    appendTargetMarkers(
      {
        ...frame,
        overlay,
        targetPulse,
        unitsBefore: this.before,
        heroesBefore: this.heroBefore,
      },
      this.markerBatches,
      MARKER_COLORS,
    );
  }

  private unitGun(u: UnitView, yaw: number, { world, dt }: Frame): number {
    // Tanks and sentries turn their guns onto what they shoot and kick back along them when they fire.
    const gun =
      u.kind === "lightTank" || u.kind === "sentry"
        ? approachAngle(
            this.gunYaw.get(u.id + 1) ?? yaw,
            this.aimOf(u.id + 1, world.step) ?? yaw,
            SLEW * dt,
          )
        : yaw;
    if (gun !== yaw) this.gunYaw.set(u.id + 1, gun);
    return gun;
  }
  private unit(frame: Frame, u: UnitView): void {
    const { world, now, camera, quality, mark, fade } = frame;
    const {
      x,
      y,
      z,
      moving,
      yaw,
      lift,
      scale: s,
    } = this.pose.track(frame, u, this.before.get(u.id) ?? u, this.facing);
    const tank = u.kind === "lightTank";
    const tint = teamRgb(u.team),
      kick = recoil(now - (this.fired.get(u.id + 1) ?? -1e9));
    const gun = this.unitGun(u, yaw, frame);
    const bx = x - Math.sin(gun) * kick,
      bz = z - Math.cos(gun) * kick;
    // Past `LOD_FAR` from the camera (or at low quality) a unit draws its far model: plain plates, no small parts.
    const cam = camera,
      detail = detailAt(
        Math.hypot(x - cam.x, lift - cam.y, z - cam.z),
        quality,
        this.lod.get(u.id),
      );
    const key = LOD_KEY[detail];
    this.lod.set(u.id, detail);
    this.slots
      .batch(key[u.kind])
      .push(tank ? x : bx, lift, tank ? z : bz, tank ? yaw : gun, s, tint);
    if (tank) {
      this.slots.batch(key.tankTurret).push(bx, lift, bz, gun, s, tint);
      this.tread[0] = treadPhase(x, z, yaw);
      this.slots.batch(key.treads).push(x, lift, z, yaw, s, this.tread);
    }
    this.pose.legs(ROBOT_LEGS[u.kind], key.robotLeg, tint);
    if (this.blitzing(world, u.owner) && moving && u.kind !== "sentry")
      this.pose.speedLines(now + u.id * 37);
    const top = tank ? 0.65 : 0.85;
    if (u.spotted)
      this.slots
        .batch("mark")
        .push(
          x,
          y + top + 0.2 + Math.sin(now / 200 + u.id) * 0.03,
          z,
          now / 300,
          0.06,
          SPOT_RGB,
        );
    const r = RING[u.kind] * UNIT_SCALE[u.kind];
    this.slots.batch("ring").flat(x, y, z, 0, r, r, tint);
    if (fade > 0)
      this.slots
        .batch("unitMark")
        .flat(x, y, z, 0, mark * MARK.unit, mark * MARK.unit, tint);
    if (u.hp < u.maxHp) this.bar(x, y + top, z, u.hp / u.maxHp, 0.6);
  }

  private minesAndShields({ world, field, now }: Frame): void {
    for (let i = 0; i < world.mines.length; i++) {
      // A laid mine blinks slowly; one riding a tank blinks fast on its roof.
      const m = world.mines[i]!,
        x = m.x / TILE,
        z = m.y / TILE,
        y = standY(world, field, x, z) + (m.stuck ? 0.3 : 0);
      const period = m.stuck ? 260 : 1000,
        on = (now + i * 137) % period < period * 0.3;
      this.slots.batch("mine").push(x, y, z, i, 1, teamRgb(m.team));
      this.slots
        .batch("lamp")
        .push(
          x,
          y + 0.08,
          z,
          0,
          0.035,
          this.glow(LAMP[m.team] ?? FLARE_RGB, on ? 1 : 0.12),
        );
    }
    for (const f of world.flags)
      if (f.fortified) {
        const x = f.x + 0.5,
          z = f.y + 0.5,
          r = 1.1 + Math.sin(now / 300) * 0.03;
        this.slots
          .batch("dome")
          .push(
            x,
            standY(world, field, x, z),
            z,
            now / 2500,
            this.size.set(r, r * 1.15, r),
            teamRgb(f.team),
          );
      }
  }

  private hero(frame: Frame, hero: HeroView): void {
    const {
      world,
      field,
      now,
      self,
      follow,
      rig,
      camera,
      quality,
      mark,
      fade,
    } = frame;
    if (hero.hp <= 0) return;
    const {
      x,
      y,
      z,
      moving,
      yaw,
      lift,
      scale: S,
    } = this.pose.track(
      frame,
      hero,
      this.heroBefore.get(hero.seat) ?? hero,
      this.facing,
    );
    if (follow && hero.seat === self) {
      rig.x = x;
      rig.z = z;
    }
    const key = -1000 - hero.seat,
      kind = heroKindOf(hero);
    const cam = camera,
      detail = detailAt(
        Math.hypot(x - cam.x, lift - cam.y, z - cam.z),
        quality,
        this.lod.get(key),
      );
    this.lod.set(key, detail);

    // Under CLOAK, Vix is a glassy shimmer with its legs still.
    if (hero.cloaked && kind === "vix")
      this.slots.batch("ghost").push(x, lift, z, yaw, S, PLAIN);
    else {
      const tint = teamRgb(hero.team);
      this.slots.batch(LOD_KEY[detail][kind]).push(x, lift, z, yaw, S, tint);
      this.pose.legs(HERO_LEGS[kind], LOD_KEY[detail].robotLeg, tint);
    }
    if (hero.blitzing && moving) this.pose.speedLines(now);
    if (hero.flare >= 0) {
      // FLARE's beacon: a pulsing red light and a thin column over the marked tile.
      const fx = (hero.flare % world.width) + 0.5,
        fz = Math.floor(hero.flare / world.width) + 0.5,
        fy = standY(world, field, fx, fz);
      const pulse = 0.6 + 0.4 * Math.sin(now / 120);
      this.slots
        .batch("lamp")
        .push(fx, fy + 0.15, fz, 0, 0.1, this.glow(FLARE_RGB, pulse));
      this.slots
        .batch("streak")
        .push(
          fx,
          fy + 1.2,
          fz,
          0,
          this.size.set(0.03, 2.4, 0.03),
          this.glow(FLARE_RGB, pulse * 0.5),
        );
    }
    const r = RING.hero;
    this.slots
      .batch("heroRing")
      .flat(
        x,
        y,
        z,
        0,
        r,
        r,
        hero.seat === self ? SELF_RGB : teamRgb(hero.team),
      );
    if (fade > 0) {
      const s = mark * MARK.hero;
      this.slots
        .batch("heroEdge")
        .flat(x, y, z, 0, s, s, hero.seat === self ? SELF_RGB : BADGE_RGB);
      this.slots.batch("heroMark").flat(x, y, z, 0, s, s, teamRgb(hero.team));
    }
    this.bar(x, y + 1.75, z, hero.hp / hero.maxHp, 1);
  }

  building(
    { world, now, dt, camera, quality }: Frame,
    i: number,
    node: BuildingNode | undefined,
  ): void {
    const b = world.buildings[i]!;
    if (!node) return;
    const dead = b.hp <= 0;
    node.alive.visible = !dead;
    node.ruin.visible = dead;
    if (dead) return;
    const at = node.alive.position,
      cam = camera;
    // Buildings are big on screen, so they turn far only `BUILDING_LOD` times further out than a unit does.
    const detail = detailAt(
      Math.hypot(at.x - cam.x, at.y - cam.y, at.z - cam.z) / BUILDING_LOD,
      quality,
      node.detail,
    );
    if (detail !== node.detail) {
      for (const mesh of node.lods[node.detail]) mesh.visible = false;
      for (const mesh of node.lods[detail]) mesh.visible = true;
      node.detail = detail;
    }
    const mat = this.teamMat[b.team] ?? this.neutralMat;
    for (const mesh of node.team) mesh.material = mat;
    if (node.pivot) {
      const key = -(b.id + 1),
        cur = node.pivot.rotation.y;
      node.pivot.rotation.y = node.aims
        ? approachAngle(
            cur,
            this.aimOf(key, world.step) ?? cur + 0.0004 * dt,
            SLEW * dt,
          )
        : (now / 1400) % (Math.PI * 2);
      // A turret's head sits on its centre, so its recoil is a nudge back from there along its aim.
      const kick = node.aims ? recoil(now - (this.fired.get(key) ?? -1e9)) : 0,
        yaw = node.pivot.rotation.y;
      if (node.aims)
        node.pivot.position.set(
          -Math.sin(yaw) * kick,
          node.pivot.position.y,
          -Math.cos(yaw) * kick,
        );
    }
    node.puffs.forEach((puff, k) => {
      const f = (now / 2600 + k / node.puffs.length + i * 0.37) % 1;
      puff.position.set(f * 0.25, f * 1.1, -f * 0.15);
      puff.scale.setScalar(0.5 + f * 1.6);
    });
    // Towers, gates and forts always show their health; one no gun may pick yet (no backdoor) wears a shield mark.
    const foot = node.alive.position,
      top = foot.y + node.height + 0.4,
      width = 1.4;
    if (b.tier >= 0 || b.kind === "fort" || b.hp < b.maxHp)
      this.bar(foot.x, top, foot.z, b.hp / b.maxHp, width);
    if (b.shielded) {
      // A blue tag just left of the bar, in the bar's own flat paint so bloom does not wash it white.
      const tag = foot.x - width / 2 - 0.16;
      this.slots
        .batch("barBack")
        .push(tag, top, foot.z, 0, this.size.set(0.2, 2.8, 1), BAR_BACK);
      this.slots
        .batch("barFill")
        .push(tag, top, foot.z, 0, this.size.set(0.14, 2.2, 1), SHIELD_RGB);
    }
  }

  /** Whether the seat's hero is under BLITZ, which speeds its robots. */
  private blitzing(world: WorldView, seat: number): boolean {
    for (const hero of world.heroes)
      if (hero.seat === seat) return hero.blitzing && hero.hp > 0;
    return false;
  }

  /** `rgb` scaled by `k` in a reused array, for a lamp's instance colour. */
  private glow(rgb: readonly number[], k: number): number[] {
    for (let i = 0; i < 3; i++) this.lamp[i] = rgb[i]! * k;
    return this.lamp;
  }

  /** Where a gun fired within the last couple of seconds, or undefined so it settles back. */
  private aimOf(key: number, step: number): number | undefined {
    // A step before the shot (a rollback re-shows an earlier world) counts as expired too.
    const since = step - (this.aimStep.get(key) ?? -Infinity);
    return since >= 0 && since < AIM_HOLD ? this.aim.get(key) : undefined;
  }

  /** A health bar: a dark back and a fill coloured by how much is left. */
  private bar(
    x: number,
    y: number,
    z: number,
    frac: number,
    width: number,
  ): void {
    const f = Math.max(0, Math.min(1, frac));
    this.slots
      .batch("barBack")
      .push(x, y, z, 0, this.size.set(width + 0.06, 1.6, 1), BAR_BACK);
    this.slots
      .batch("barFill")
      .push(
        x - ((1 - f) * width) / 2,
        y,
        z,
        0,
        this.size.set(width * f, 1, 1),
        f > 0.5 ? GOOD! : f > 0.25 ? FAIR! : POOR!,
      );
  }
}
