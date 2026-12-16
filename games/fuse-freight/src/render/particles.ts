import { blit, type Paint, type Sprite } from "./sprites.js";
import { PIXEL_FONT } from "./train-painter.js";
export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  grow: number;
  color: string;
  kind: "dot" | "ring" | "puff" | "shard" | "text" | "ghost";
  text?: string;
  spin?: number;
  angle?: number;
  sprite?: Sprite;
  /** Where a ghost wagon flies to. */
  tx?: number;
  ty?: number;
}

const MAX_PARTICLES = 900;

function drawParticle(g: Paint, p: Particle): void {
  const alpha = Math.max(0, p.life / p.max);
  switch (p.kind) {
    case "dot":
      g.fillStyle = p.color;
      g.globalAlpha = alpha;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      break;
    case "shard":
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.angle ?? 0);
      g.globalAlpha = alpha;
      g.fillStyle = p.color;
      g.fillRect(-p.size, -0.8, p.size * 2, 1.6);
      g.restore();
      break;
    case "ring":
      g.globalAlpha = alpha;
      g.strokeStyle = p.color;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      g.stroke();
      break;
    case "puff":
      // Soft-edged: a solid core and a fainter rim, fading as it rises.
      g.fillStyle = p.color;
      g.globalAlpha = alpha * 0.16;
      g.beginPath();
      g.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = alpha * 0.22;
      g.beginPath();
      g.arc(
        p.x - p.size * 0.15,
        p.y - p.size * 0.15,
        p.size * 0.6,
        0,
        Math.PI * 2,
      );
      g.fill();
      break;
    case "ghost":
      if (p.sprite)
        blit(g, p.sprite, p.x, p.y, p.angle ?? 0, alpha, 0.6 + alpha * 0.4);
      break;
    case "text": {
      g.globalAlpha = Math.min(1, alpha * 2);
      g.font = `${p.size}px ${PIXEL_FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineWidth = 3;
      g.strokeStyle = "#05060c";
      g.strokeText(p.text ?? "", p.x, p.y);
      g.fillStyle = p.color;
      g.fillText(p.text ?? "", p.x, p.y);
      break;
    }
  }

  g.globalAlpha = 1;
}
export function createParticles(g: Paint) {
  let particles: Particle[] = [];
  const add = (p: Particle) => {
    if (particles.length < MAX_PARTICLES) particles.push(p);
  };
  const burst = (
    x: number,
    y: number,
    color: string,
    count: number,
    speed: number,
    kind: Particle["kind"] = "dot",
    life = 0.6,
  ) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2,
        s = speed * (0.35 + Math.random() * 0.65);
      add({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: life * (0.6 + Math.random() * 0.4),
        max: life,
        size:
          kind === "shard" ? 2 + Math.random() * 2 : 1.5 + Math.random() * 2,
        grow: 0,
        color,
        kind,
        spin: (Math.random() - 0.5) * 12,
        angle: a,
      });
    }
  };
  const ring = (
    x: number,
    y: number,
    color: string,
    size: number,
    life = 0.45,
  ) =>
    add({
      x,
      y,
      vx: 0,
      vy: 0,
      life,
      max: life,
      size,
      grow: size * 4,
      color,
      kind: "ring",
    });
  const text = (
    x: number,
    y: number,
    value: string,
    color: string,
    size: number,
    life = 1.1,
  ) =>
    add({
      x,
      y,
      vx: 0,
      vy: -26,
      life,
      max: life,
      size,
      grow: 0,
      color,
      kind: "text",
      text: value,
    });

  function tick(dt: number): void {
    for (const p of particles) {
      p.life -= dt;
      if (p.kind === "ghost" && p.tx !== undefined && p.ty !== undefined) {
        const k = Math.min(1, dt * 9);
        p.x += (p.tx - p.x) * k;
        p.y += (p.ty! - p.y) * k;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === "dot" || p.kind === "shard") {
        p.vx *= 0.9;
        p.vy *= 0.9;
      }
      if (p.kind === "puff") {
        p.vx *= 0.97;
        p.vy *= 0.97;
      }
      p.size += p.grow * dt;
      if (p.spin) p.angle = (p.angle ?? 0) + p.spin * dt;
    }
    particles = particles.filter((p) => p.life > 0);
  }

  function draw(): void {
    for (const p of particles) drawParticle(g, p);
  }
  function clear(): void {
    particles = [];
  }
  return { add, burst, ring, text, tick, clear, draw };
}
