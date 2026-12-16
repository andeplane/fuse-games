import type { WorldView } from "../engine/view.js";
import { BALL_RADIUS, SAND_Y } from "../engine/view-kit.js";
import { NET, SAND, SIDE, SIDE_LIGHT, hexA } from "./palette.js";
import type { Jelly } from "./jelly.js";
import { huesOf, type Hue } from "./scene-teams.js";
import type { Cue } from "./cues.js";
const TAU = Math.PI * 2;

interface BurstStyle {
  count: number;
  speed: number;
  up: number;
  gravity: number;
  size: number;
}

interface RingStyle {
  from: number;
  to: number;
  max: number;
}

const MAX_PARTICLES = 400;
const BURST_STYLES = {
  hit: { count: 10, speed: 260, up: 60, gravity: 500, size: 3 },
  net: { count: 8, speed: 220, up: 40, gravity: 500, size: 2.5 },
  floor: { count: 6, speed: 180, up: 140, gravity: 900, size: 2.6 },
  land: { count: 7, speed: 120, up: 70, gravity: 700, size: 2.2 },
  point: { count: 26, speed: 380, up: 120, gravity: 600, size: 3.5 },
  win: { count: 22, speed: 420, up: 100, gravity: 400, size: 3.5 },
} satisfies Record<string, BurstStyle>;
const RING_STYLES = {
  hit: { from: BALL_RADIUS, to: BALL_RADIUS + 26, max: 0.28 },
  net: { from: 10, to: 34, max: 0.22 },
  point: { from: 20, to: 140, max: 0.6 },
} satisfies Record<string, RingStyle>;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  gravity: number;
}
interface Ring {
  x: number;
  y: number;
  from: number;
  to: number;
  life: number;
  max: number;
  color: string;
}
interface Banner {
  text: string;
  sub: string;
  color: string;
  at: number;
  ms: number;
}

type PointCue = Extract<Cue, { kind: "point" }>;
type WinCue = Extract<Cue, { kind: "over" }>;
type HitCue = Extract<Cue, { kind: "hit" }>;

export class Effects {
  private readonly particles: Particle[] = [];
  private readonly rings: Ring[] = [];
  readonly flashes: [number, number] = [0, 0];
  shake = 0;
  ballSquash = 0;
  banner: Banner | undefined;
  private readonly random: () => number;
  private readonly jelly: Jelly;
  private readonly calm: boolean;

  constructor(random: () => number, jelly: Jelly, calm: boolean) {
    this.random = random;
    this.jelly = jelly;
    this.calm = calm;
  }

  private burst(
    x: number,
    y: number,
    color: string,
    style: BurstStyle,
    count = style.count,
  ): void {
    const { random } = this;
    const { speed, up, gravity, size } = style;
    for (let i = 0; i < count; i++) {
      const angle = random() * TAU,
        v = speed * (0.35 + random() * 0.65);
      const max = 0.35 + random() * 0.45;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v - up,
        life: max,
        max,
        size: size * (0.6 + random() * 0.8),
        color,
        gravity,
      });
    }
    const excess = this.particles.length - MAX_PARTICLES;
    if (excess > 0) {
      for (let i = 0; i < MAX_PARTICLES; i++)
        this.particles[i] = this.particles[i + excess]!;
      this.particles.length = MAX_PARTICLES;
    }
  }

  private ring(
    x: number,
    y: number,
    color: string,
    { from, to, max }: RingStyle,
  ): void {
    this.rings.push({ x, y, from, to, life: max, max, color });
  }

  private hit(cue: HitCue, hues: readonly [Hue, Hue]): void {
    const strength = Math.min(1, cue.speed / 8);
    this.jelly.kick(cue.slot, 0.5 + strength * 0.5);
    this.flashes[cue.side] = 1;
    this.ring(cue.x, cue.y, SIDE_LIGHT[hues[cue.side]]!, RING_STYLES.hit);
    this.burst(cue.x, cue.y, SIDE[hues[cue.side]]!, BURST_STYLES.hit);
    this.ballSquash = 0.22;
    if (!this.calm) this.shake = Math.max(this.shake, 2 + strength * 3);
  }

  private point(
    cue: PointCue,
    view: WorldView,
    labels: readonly string[],
    now: number,
    hues: readonly [Hue, Hue],
  ): void {
    const kings = view.format === "2v2v2";
    const winner = cue.loser === 0 ? 1 : 0,
      color = SIDE[hues[winner]]!;
    this.ring(view.ball.x, view.ball.y, color, RING_STYLES.point);
    this.burst(view.ball.x, view.ball.y, color, BURST_STYLES.point);
    if (!this.calm) this.shake = Math.max(this.shake, 5);
    const matchPoint = cue.matchPoint !== -1 && view.winner === -1;
    const name = labels[winner]!.toUpperCase();
    this.banner = kings
      ? {
          // King of the court: the winners stay on, the losers make way for the waiting team.
          text: cue.scored ? `POINT ${name}` : `${name} TAKE THE CROWN`,
          sub:
            view.winner !== -1
              ? ""
              : matchPoint
                ? "MATCH POINT"
                : `${labels[cue.loser]!.toUpperCase()} OUT · ${labels[2]!.toUpperCase()} IN`,
          color,
          at: now,
          ms: 1700,
        }
      : {
          text: cue.scored ? `POINT ${name}` : "SIDE OUT",
          sub: cue.scored
            ? matchPoint
              ? "MATCH POINT"
              : `${view.score[0]} – ${view.score[1]}`
            : `${name} SERVES`,
          color,
          at: now,
          ms: 1500,
        };
  }

  private win(
    cue: WinCue,
    view: WorldView,
    labels: readonly string[],
    now: number,
    hues: readonly [Hue, Hue],
    W: number,
  ): void {
    const { random } = this;
    const kings = view.format === "2v2v2";
    this.banner = {
      text: `${labels[cue.winner]!.toUpperCase()} WINS!`,
      sub: kings
        ? [0, 1, 2].map((team) => view.points[team] ?? 0).join(" – ")
        : `${view.score[0]} – ${view.score[1]}`,
      color: SIDE[hues[cue.winner]]!,
      at: now,
      ms: 1e9,
    };
    for (let i = 0; i < 4; i++)
      this.burst(
        W / 4 + random() * (W / 2),
        150 + random() * 150,
        SIDE[hues[cue.winner]]!,
        BURST_STYLES.win,
      );
  }

  react(
    cues: readonly Cue[],
    view: WorldView,
    now: number,
    labels: readonly string[],
    W: number,
  ): void {
    const hues = huesOf(view);
    for (const cue of cues) {
      switch (cue.kind) {
        case "hit":
          this.hit(cue, hues);
          break;
        case "net":
          this.burst(cue.x, cue.y, NET, BURST_STYLES.net);
          this.ring(cue.x, cue.y, NET, RING_STYLES.net);
          break;
        case "floor":
          this.ballSquash = Math.min(0.3, cue.speed / 20);
          this.burst(
            cue.x,
            SAND_Y - 2,
            SAND,
            BURST_STYLES.floor,
            BURST_STYLES.floor.count +
              Math.round(Math.min(10, cue.speed * 1.5)),
          );
          break;
        case "land":
          this.jelly.kick(cue.slot, 0.8);
          this.burst(cue.x, SAND_Y - 1, hexA(SAND, 0.9), BURST_STYLES.land);
          break;
        case "jump":
          this.jelly.spring(cue.slot, 1);
          break;
        case "point":
          this.point(cue, view, labels, now, hues);
          break;
        case "over":
          this.win(cue, view, labels, now, hues, W);
          break;
        case "serve":
          break;
      }
    }
  }

  advance(dt: number): void {
    let liveParticles = 0;
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.y > SAND_Y + 4 && p.vy > 0) {
        p.y = SAND_Y + 4;
        p.vy *= -0.3;
        p.vx *= 0.6;
      }
      if (p.life > 0) this.particles[liveParticles++] = p;
    }
    this.particles.length = liveParticles;
    let liveRings = 0;
    for (const r of this.rings) {
      r.life -= dt;
      if (r.life > 0) this.rings[liveRings++] = r;
    }
    this.rings.length = liveRings;
    this.shake *= Math.exp(-dt * 14);
    this.ballSquash *= Math.exp(-dt * 12);
    this.flashes[0] *= Math.exp(-dt * 8);
    this.flashes[1] *= Math.exp(-dt * 8);
  }

  draw(c: CanvasRenderingContext2D): void {
    c.globalCompositeOperation = "lighter";
    for (const r of this.rings) {
      const t = 1 - r.life / r.max;
      c.strokeStyle = hexA(r.color, (1 - t) * 0.9);
      c.lineWidth = 3 * (1 - t) + 1;
      c.beginPath();
      c.arc(r.x, r.y, r.from + (r.to - r.from) * t, 0, TAU);
      c.stroke();
    }
    for (const p of this.particles) {
      c.fillStyle = p.color.startsWith("#")
        ? hexA(p.color, p.life / p.max)
        : p.color;
      c.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    c.globalCompositeOperation = "source-over";
  }

  clear(): void {
    this.particles.length = 0;
    this.rings.length = 0;
  }
}
