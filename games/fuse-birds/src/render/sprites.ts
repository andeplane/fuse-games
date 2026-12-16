import type Phaser from "phaser";

export const COLORS = ["#6df4ed", "#ff6ec7", "#bded76", "#ffb75e", "#b797ff"];

export function createSprites(textures: Phaser.Textures.TextureManager) {
  for (let slot = 0; slot < COLORS.length; slot++) birdTexture(textures, slot);
  crateTexture(textures);
}

function birdTexture(
  textures: Phaser.Textures.TextureManager,
  slot: number,
): void {
  const tex = textures.createCanvas(`bird-${slot}`, 96, 96)!;
  const c = tex.context,
    color = COLORS[slot]!;
  c.translate(48, 51);
  // Original painted sprite: plumage, shaded wing, crest, cream face and gold beak.
  const body = c.createRadialGradient(-10, -15, 1, 0, 1, 37);
  body.addColorStop(0, "#e1ffff");
  body.addColorStop(0.3, color);
  body.addColorStop(1, "#163954");
  c.fillStyle = "#fcac5c";
  c.fillRect(-17, 28, 13, 7);
  c.fillRect(6, 28, 13, 7);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(-24, 13);
  c.lineTo(-44, -4);
  c.lineTo(-36, 22);
  c.closePath();
  c.fill();
  c.fillStyle = body;
  c.beginPath();
  c.ellipse(0, 0, 31, 32, -0.1, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "rgba(187,255,248,.85)";
  c.lineWidth = 1.5;
  c.stroke();
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(-12, -27);
  c.lineTo(-18, -44);
  c.lineTo(-2, -33);
  c.lineTo(7, -42);
  c.lineTo(11, -26);
  c.fill();
  c.fillStyle = "rgba(2,31,60,.4)";
  c.beginPath();
  c.ellipse(-12, 11, 15, 18, -0.65, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "rgba(198,255,250,.35)";
  c.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.moveTo(-24 + i * 6, 2);
    c.quadraticCurveTo(-21 + i * 6, 15, -7 + i * 3, 20);
    c.stroke();
  }
  c.fillStyle = "#fff1ce";
  c.beginPath();
  c.ellipse(14, -3, 15, 19, 0.1, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#091629";
  c.beginPath();
  c.ellipse(19, -9, 4, 6, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#ffffff";
  c.fillRect(18, -12, 2, 2);
  c.fillStyle = "#ffce70";
  c.beginPath();
  c.moveTo(24, -1);
  c.lineTo(42, 4);
  c.lineTo(25, 10);
  c.closePath();
  c.fill();
  c.fillStyle = "#b96c4b";
  c.beginPath();
  c.moveTo(25, 5);
  c.lineTo(42, 4);
  c.lineTo(25, 10);
  c.fill();
  tex.refresh();
}
function crateTexture(textures: Phaser.Textures.TextureManager): void {
  const tex = textures.createCanvas("bird-crate", 64, 64)!,
    c = tex.context;
  c.fillStyle = "#152d46";
  c.fillRect(6, 8, 52, 48);
  const fill = c.createLinearGradient(0, 10, 0, 56);
  fill.addColorStop(0, "#e4b980");
  fill.addColorStop(1, "#75504f");
  c.fillStyle = fill;
  c.fillRect(9, 11, 46, 42);
  c.strokeStyle = "#402c40";
  c.lineWidth = 2;
  for (let y = 20; y < 52; y += 10) {
    c.beginPath();
    c.moveTo(10, y);
    c.lineTo(54, y);
    c.stroke();
  }
  c.fillStyle = "#397c87";
  c.fillRect(12, 9, 7, 46);
  c.fillRect(45, 9, 7, 46);
  c.fillStyle = "#87fff2";
  // Three pellets identify the actual Scatter refill, rather than a medical cross.
  for (const [x, y] of [
    [25, 37],
    [32, 27],
    [40, 37],
  ]) {
    c.beginPath();
    c.arc(x!, y!, 4, 0, Math.PI * 2);
    c.fill();
  }
  c.strokeStyle = "#78d9d7";
  c.strokeRect(7, 9, 50, 46);
  tex.refresh();
}
