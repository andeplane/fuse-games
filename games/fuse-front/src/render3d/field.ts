/**
 * The three.js battlefield: a heightmapped desert built once per match, a sun with soft shadows, a tilted RTS camera
 * and instanced procedural models (`models.ts`). It reads a `WorldView` and interpolates
 * positions between two frames for display only; nothing here writes to the simulation.
 */
import * as THREE from "three";
import * as rig from "./rig.js";
import { type UnitView, type WorldView } from "../engine/view.js";
import { EventDedupe, type StampedEvent } from "../render/cues.js";
import {
  NO_OVERLAY,
  TargetPulse,
  type Overlay,
  type Renderer,
  type ZoomAnchor,
} from "../render/renderer.js";
import { FX_LAYER, FxLayer } from "./effects3d.js";
import {
  QualityGovernor,
  cuesOf,
  softwareRenderer,
  type Cue,
  type CueContext,
  type Quality,
} from "./fx.js";
import { Look, addRim, desertSky } from "./post.js";
import { detailMaps, paintMaterials, setDetail, type Paint } from "./models.js";
import { FieldStructures } from "./field-structures.js";
import {
  heightField,
  normalMap,
  standY,
  resFor,
  tileNoise,
  type HeightField,
} from "./terrain.js";
import { FieldSlots } from "./field-slots.js";
import { addGround } from "./field-ground.js";
import {
  FieldActors,
  TILE,
  TEAM_HEX,
  NEUTRAL_HEX,
  WRECK_HEX,
} from "./field-actors.js";

/** Effects waiting for the next frame at most; a burst past it (a long stall) drops the rest. */
const MAX_PENDING = 512;
/** Tiles from the camera's target the sun's shadow box reaches at most. */
const SHADOW_REACH = 96;
/** The GPU's name, unmasked where the browser allows. */
function rendererName(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
): string {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return String(
    gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "",
  );
}

/** A tiling, mipmapped DataTexture of linear data (a normal map). */
function dataTexture(data: Uint8Array, size: number) {
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = tex.needsUpdate = true;
  tex.anisotropy = 4;
  return tex;
}

export class Field3D implements Renderer {
  follow = true;
  overlay: Overlay = NO_OVERLAY;
  private readonly pulse = new TargetPulse();
  private readonly gl: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(rig.FOV, 1, 0.5, 200);
  private readonly sun = new THREE.DirectionalLight(0xffe0b0, 3.2);
  private readonly rig: rig.Rig = { x: 0, z: 0, distance: rig.START };
  private readonly dedupe = new EventDedupe();
  private readonly fx = new FxLayer();
  private readonly look: Look;
  private readonly governor: QualityGovernor;
  /** The newest world drawn and its units by id, for placing effects. */
  private latest: WorldView | undefined;
  private readonly unitsNow = new Map<number, UnitView>();
  private readonly pending: Cue[] = [];
  /** Lives as long as the renderer: unit bodies, team materials, textures. */
  private readonly owned: { dispose(): void }[] = [];
  /** Lives for one match: the ground, water, rocks, bridges, buildings and flags. */
  private match: { dispose(): void }[] = [];
  private readonly matchGroup = new THREE.Group();
  private matchId = "";
  private field: HeightField | undefined;
  /** The ground's chunks (`terrainChunks`), culled one by one. */
  private ground: THREE.Mesh[] = [];

  private readonly slots: FieldSlots;
  private readonly actors: FieldActors;
  private readonly teamMat: THREE.MeshStandardMaterial[];
  private readonly neutralMat: THREE.MeshStandardMaterial;

  private readonly wreckMat: THREE.MeshStandardMaterial;
  private readonly paints: Record<Paint, THREE.MeshStandardMaterial>;

  private readonly structures = new FieldStructures(this.matchGroup);

  private readonly detail = detailMaps();
  private readonly ghost = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x2a70ff, emissiveIntensity: 0.6, metalness: 1, roughness: 0.05, transparent: true, depthWrite: false }); // prettier-ignore
  private lastNow = 0;
  private readonly waterNormal: THREE.DataTexture;
  private readonly sandNormal: THREE.DataTexture;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly hit = new THREE.Vector3();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hits: THREE.Intersection[] = [];
  private lastBox = { x: 0, y: 0, w: 1, h: 1 };
  private cssW = 1;
  private cssH = 1;
  /** The farthest zoom on this match's map (`rig.farFor`). */
  private far = rig.FAR;

  /**
   * Throws when the canvas cannot give a WebGL2 context; the page then falls back to the pixel battlefield. Without a
   * forced `quality` it starts high (low on a software rasteriser) and drops to low when frames run slow.
   */
  // prettier-ignore
  constructor(readonly canvas: HTMLCanvasElement, quality?: Quality) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.gl.shadowMap.enabled = true;
    // A software rasteriser (SwiftShader, llvmpipe) cannot keep up with the post chain: it starts low.
    this.governor = new QualityGovernor(quality, undefined, undefined, undefined, softwareRenderer(rendererName(this.gl.getContext())) ? "low" : "high");
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.look = new Look(this.gl, this.scene, this.camera, this.governor.level);
    this.camera.layers.enable(FX_LAYER);
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    const haze = new THREE.Color(0xd6c3a0);
    this.scene.background = haze;
    this.scene.fog = new THREE.Fog(haze, 30, 80);
    this.scene.add(new THREE.HemisphereLight(0xc8dcf0, 0x9a7448, 0.55), this.fx.group);
    this.scene.environment = this.keep(desertSky(this.gl, new THREE.Vector3(-30, 28, 14)));
    this.scene.environmentIntensity = 0.55;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 3;
    Object.assign(this.sun.shadow, { bias: -0.0005, normalBias: 0.03 });
    this.scene.add(this.sun, this.sun.target, this.matchGroup);

    const std = (hex: number, roughness = 0.6, metalness = 0.35) =>
      this.keep(new THREE.MeshStandardMaterial({ color: hex, roughness, metalness, side: THREE.DoubleSide }));
    this.teamMat = TEAM_HEX.map((hex) => std(hex));
    this.neutralMat = std(NEUTRAL_HEX);
    this.wreckMat = std(WRECK_HEX, 0.9, 0.1);
    this.paints = paintMaterials();
    for (const m of Object.values(this.paints)) {
      // Track rubber keeps its own shader patch (the link scroll) and needs no rim.
      if (m !== this.paints.tread) addRim(m);
      this.owned.push(m, ...(m.map ? [m.map] : []));
    }
    this.owned.push(this.structures.cloth, this.structures.puffGeo, this.structures.puffMat, this.detail.normal, this.detail.rough, this.detail.grime, this.ghost);
    setDetail(this.paints, this.governor.level === "high" ? this.detail : undefined);

    this.structures.prepare([...this.teamMat, this.neutralMat], (thing) => this.keep(thing));

    // Procedural detail, no image files: ripples for the water, fine grain for the sand.
    const size = 128;
    this.waterNormal = this.keep(dataTexture(normalMap(tileNoise(size, 8, 11), size, 6), size));
    // Wind ripples two to a tile, bent by a slow noise so they meander, over fine grain.
    const grain = tileNoise(size, 16, 5), bend = tileNoise(size, 3, 6);
    const ripples = grain.map((g, i) => g * 0.7 + 0.06 * Math.sin(((i % size) / size * 8 + bend[i]! * 4) * Math.PI * 2));
    this.sandNormal = this.keep(dataTexture(normalMap(ripples, size, 4), size));

    this.slots = new FieldSlots(this.scene, (thing) => this.keep(thing), this.paints, this.ghost);
    this.actors = new FieldActors(this.slots, this.teamMat, this.neutralMat);
  }

  private keep<T extends { dispose(): void }>(thing: T): T {
    this.owned.push(thing);
    return thing;
  }

  private own<T extends { dispose(): void }>(thing: T): T {
    this.match.push(thing);
    return thing;
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.look.setSize(this.cssW, this.cssH, dpr);
    this.camera.aspect = this.cssW / this.cssH;
    this.camera.updateProjectionMatrix();
  }

  pan(dx: number, dy: number, world: WorldView): void {
    this.follow = false;
    rig.panRig(this.rig, dx, dy, this.cssH);
    rig.clampRig(this.rig, world.width, world.height, this.camera.aspect);
  }

  zoom(factor: number, anchor?: ZoomAnchor): void {
    if (!anchor) return rig.zoomRig(this.rig, factor, this.far);
    // At a zoom limit nothing moves, so the hero stays followed.
    const next = { ...this.rig };
    rig.zoomRig(next, factor, this.far);
    if (next.distance === this.rig.distance) return;
    this.follow = false;
    // The ground's height under the anchor makes the plane the zoom holds: the picked point itself stays put.
    const point = this.groundPoint(anchor.x, anchor.y);
    rig.zoomRigAt(
      this.rig,
      factor,
      this.ndc.x,
      this.ndc.y,
      this.camera.aspect,
      anchor.world.width,
      anchor.world.height,
      point?.y ?? 0,
    );
  }

  lookAt(fx: number, fy: number, world: WorldView): void {
    this.follow = false;
    this.rig.x = fx * world.width;
    this.rig.z = fy * world.height;
    rig.clampRig(this.rig, world.width, world.height, this.camera.aspect);
  }

  /** Where the four screen corners meet the ground, as a box in fractions of the map. */
  box(world: WorldView) {
    this.place();
    const rect = rig.groundBounds(this.rig, this.camera.aspect);
    if (!rect) return this.lastBox;
    const f = (v: number, size: number) => Math.min(1, Math.max(0, v / size));
    const x = f(rect.left, world.width);
    const y = f(rect.top, world.height);
    const w = f(rect.right, world.width) - x;
    const h = f(rect.bottom, world.height) - y;
    const last = this.lastBox;
    if (last.x !== x || last.y !== y || last.w !== w || last.h !== h)
      this.lastBox = { x, y, w, h };
    return this.lastBox;
  }

  screenOf(at: { x: number; y: number }, world: WorldView) {
    this.place();
    const x = at.x / TILE,
      z = at.y / TILE,
      y = this.field ? standY(world, this.field, x, z) + 1 : 1;
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return undefined;
    return { x: ((v.x + 1) / 2) * this.cssW, y: ((1 - v.y) / 2) * this.cssH };
  }

  /** The tile under a CSS point: a ray from the camera against the ground mesh (or y = 0 off it). */
  tileAt(dx: number, dy: number, world: WorldView) {
    const point = this.groundPoint(dx, dy);
    if (!point) return undefined;
    const x = Math.floor(point.x),
      y = Math.floor(point.z);
    return x >= 0 && y >= 0 && x < world.width && y < world.height
      ? { x, y }
      : undefined;
  }

  /** The ground point under a CSS point (leaving its device point in `ndc`), or undefined if the ray misses it. */
  private groundPoint(dx: number, dy: number): THREE.Vector3 | undefined {
    this.place();
    this.ndc.set((dx / this.cssW) * 2 - 1, 1 - (dy / this.cssH) * 2);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    this.hits.length = 0;
    this.raycaster.intersectObjects(this.ground, false, this.hits);
    return (
      this.hits[0]?.point ??
      this.raycaster.ray.intersectPlane(this.plane, this.hit) ??
      undefined
    );
  }

  /**
   * Queues an engine event's effects once per match, however often rollback delivers it. They start on the next
   * frame, on its clock, so even a flash shorter than a slow frame is seen once.
   */
  event(matchId: string, stamped: StampedEvent): void {
    if (!this.dedupe.accept(matchId, stamped) || matchId !== this.matchId)
      return;
    if (this.latest && this.pending.length < MAX_PENDING)
      this.pending.push(...cuesOf(stamped.event, this.cueContext(this.latest)));
  }

  // prettier-ignore
  private cueContext(world: WorldView): CueContext {
    return {
      kindOf: (id) => this.unitsNow.get(id)?.kind,
      teamOf: (mark) => mark.of === "unit" ? this.unitsNow.get(mark.id)?.team ?? -1
        : mark.of === "hero" ? world.heroes.find((h) => h.seat === mark.id)?.team ?? -1
        : world.buildings.find((b) => b.id === mark.id)?.team ?? -1,
      site: (id) => {
        const b = world.buildings.find((each) => each.id === id);
        return b && { x: b.x + 0.5, z: b.y + 0.5 };
      },
      heroAt: (seat) => {
        const h = world.heroes.find((each) => each.seat === seat);
        return h && { x: h.x / TILE, z: h.y / TILE, team: h.team };
      },
      factories: (team) => world.buildings.filter((b) => b.team === team && b.hp > 0 && b.kind.endsWith("Factory"))
        .map((b) => ({ x: b.x + 0.5, z: b.y + 0.5 })),
    };
  }

  /**
   * Copies the rig onto the camera, the sun's shadow box and the fog. Zoomed out, the fog recedes so the map stays
   * clear, the shadow box stops growing (one 2048 map over a whole big map would be mush) and ambient occlusion rests.
   */
  private place(): void {
    const { distance } = this.rig;
    const at = rig.eye(this.rig);
    this.camera.position.set(at.x, at.y, at.z);
    this.camera.lookAt(this.rig.x, 0, this.rig.z);
    if (this.camera.far !== distance * 2 + 60) {
      this.camera.far = distance * 2 + 60;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    const strategic = rig.markerFade(distance);
    this.look.setFar(strategic > 0.5);
    const reach = Math.min(SHADOW_REACH, distance * 0.9 + 6);
    const cam = this.sun.shadow.camera;
    if (cam.right !== reach) {
      cam.left = cam.bottom = -reach;
      cam.right = cam.top = reach;
      cam.far = 120;
      cam.updateProjectionMatrix();
    }
    // The sun moves in whole shadow texels, so shadow edges hold still while the camera glides.
    const texel = (2 * reach) / 2048,
      sx = Math.round(this.rig.x / texel) * texel,
      sz = Math.round(this.rig.z / texel) * texel;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx - 30, 28, sz + 14);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = distance * (1.1 + strategic);
    fog.far = distance * (3 + 2 * strategic);
  }

  draw(
    matchId: string,
    world: WorldView,
    older: WorldView | undefined,
    t: number,
    self: number,
    now: number,
  ): void {
    this.adopt(matchId, world);
    const field = this.field!;
    this.actors.observe(older, world);
    const fresh = world !== this.latest;
    if (fresh) {
      this.latest = world;
      this.unitsNow.clear();
      for (const u of world.units) this.unitsNow.set(u.id, u);
    }
    if (this.governor.sample(now - this.lastNow)) {
      this.look.setQuality(this.governor.level);
      setDetail(
        this.paints,
        this.governor.level === "high" ? this.detail : undefined,
      );
    }
    const dt = Math.min(100, Math.max(0, now - this.lastNow));
    this.lastNow = now;
    this.actors.shots(world, now, fresh);
    this.slots.begin();
    const mark = this.rig.distance,
      fade = rig.markerFade(mark);
    this.slots.markMat.opacity = 0.9 * fade;
    this.ghost.opacity = 0.2 + 0.08 * Math.sin(now / 70);
    const frame = {
      world,
      field,
      now,
      t,
      self,
      dt,
      rig: this.rig,
      follow: this.follow,
      camera: this.camera.position,
      quality: this.governor.level,
      mark,
      fade,
    };
    this.actors.draw(frame, this.overlay, this.pulse);
    rig.clampRig(this.rig, world.width, world.height, this.camera.aspect);
    this.structures.draw(frame, this.slots, this.actors);
    this.slots.upload();
    this.waterNormal.offset.set((now / 60000) % 1, (now / 23000) % 1);
    const ground = (x: number, z: number) => standY(world, field, x, z);
    for (const cue of this.pending) this.fx.play(cue, now, ground);
    this.pending.length = 0;
    this.fx.update(now);
    this.place();
    this.look.render();
  }

  /** A new match: frees the old ground and builds this map's, with the camera back on the hero at the opening zoom. */

  private adopt(matchId: string, world: WorldView): void {
    if (matchId === this.matchId && this.field) return;
    this.clearMatch();
    this.fx.clear();
    this.pending.length = 0;
    this.latest = undefined;
    this.matchId = matchId;
    this.far = rig.farFor(world.width, world.height);
    this.follow = true;
    this.actors.reset();
    this.rig.x = world.width / 2;
    this.rig.z = world.height / 2;
    this.rig.distance = rig.startFor(this.cssH);
    const field = (this.field = heightField(world, resFor(world)));
    this.ground = addGround({
      world,
      field,
      sandNormal: this.sandNormal,
      waterNormal: this.waterNormal,
      matchGroup: this.matchGroup,
      own: (thing) => this.own(thing),
    });

    this.structures.build({
      world,
      field,
      quality: this.governor.level,
      paints: this.paints,
      neutralMat: this.neutralMat,
      own: (thing) => this.own(thing),
    });
  }

  private clearMatch(): void {
    for (const thing of this.match) thing.dispose();
    this.match = [];
    this.matchGroup.clear();
    this.structures.clear();
    this.ground = [];
    this.field = undefined;
  }

  /** Copy the current presentation while the WebGL drawing buffer is valid. */
  capture(): string {
    this.look.render();
    return this.canvas.toDataURL("image/png");
  }

  dispose(): void {
    this.clearMatch();
    this.fx.dispose();
    this.look.dispose();
    this.slots.dispose();
    for (const thing of this.owned) thing.dispose();
    this.gl.dispose();
    // Release the context now: every room makes a new canvas, and browsers cap live WebGL contexts.
    this.gl.forceContextLoss();
  }
}
