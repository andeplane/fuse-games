import type { Brush } from "./scene.js";
import type { WorldView } from "../engine/view.js";
export const CEMETERY_WIDTH = 1000;
export const CEMETERY_HEIGHT = 620;

export function skyline({ c, ellipse, rect, text }: Brush) {
  c.shadowColor = "#b7e8d1";
  c.shadowBlur = 40;
  ellipse(820, 44, 30, 30, "#c1d9ce");
  c.shadowBlur = 0;
  // Ruined chapel, arched windows and crooked iron boundary.
  c.fillStyle = "#1b2638";
  c.beginPath();
  c.moveTo(376, 100);
  c.lineTo(380, 30);
  c.lineTo(418, 30);
  c.lineTo(436, 8);
  c.lineTo(456, 30);
  c.lineTo(469, 25);
  c.lineTo(492, 42);
  c.lineTo(550, 30);
  c.lineTo(568, 45);
  c.lineTo(625, 44);
  c.lineTo(637, 100);
  c.fill();
  for (const x of [411, 458, 532, 578]) {
    c.fillStyle = "#080f1c";
    c.beginPath();
    c.roundRect(x, 49, 20, 45, [10, 10, 0, 0]);
    c.fill();
    rect(x + 8, 53, 3, 34, "#446d68");
  }
  text("ST. HOLLOW", 502, 88, 11, "#819f9b");
  for (let x = 20; x < 1000; x += 23) {
    rect(x, 76, 3, 37, "#111723");
    c.beginPath();
    c.moveTo(x - 4, 80);
    c.lineTo(x + 1, 69);
    c.lineTo(x + 6, 80);
    c.fillStyle = "#111723";
    c.fill();
  }
  rect(10, 91, 980, 3, "#0e1722");
}

export function paths(
  { c, ellipse, rect }: Brush,
  bounds: { top: number; left: number; width: number; height: number },
) {
  const { top, left, width, height } = bounds;
  // Continue the cemetery paths and unoccupied plots outside the arena.
  for (let y = Math.floor(top / 54) * 54; y < top + height; y += 54) {
    for (let x = Math.floor(left / 64) * 64; x < left + width; x += 64) {
      if (x + 64 > 0 && x < CEMETERY_WIDTH && y + 54 > 0 && y < CEMETERY_HEIGHT)
        continue;
      rect(x + 3, y + 3, 56, 46, "#26393e");
      rect(x + 8, y + 8, 48, 2, "#31484c");
      if ((x / 64 + y / 54) % 3 !== 0) continue;
      ellipse(x + 29, y + 35, 22, 7, "#111b26");
      c.fillStyle = "#425359";
      c.beginPath();
      c.roundRect(x + 23, y + 12, 13, 23, [7, 7, 1, 1]);
      c.fill();
    }
  }
  c.strokeStyle = "#61706b";
  c.lineWidth = 3;
  c.beginPath();
  c.roundRect(1, 2, CEMETERY_WIDTH - 2, CEMETERY_HEIGHT - 4, 8);
  c.stroke();
}

export function lawn({ c, rect }: Brush) {
  // Stone floor, broad central paths, grass and candles.
  for (let y = 112; y < 600; y += 30)
    for (let x = 25; x < 980; x += 48) {
      const n = (x * 13 + y * 7) % 23;
      rect(
        x + (y % 60 ? 20 : 0),
        y,
        44,
        26,
        `rgba(112,150,146,${0.025 + n * 0.002})`,
      );
    }
  for (let i = 0; i < 75; i++) {
    const x = 28 + ((i * 139) % 940),
      y = 116 + ((i * 97) % 470);
    c.strokeStyle = "#34594b";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x - 3, y - 8);
    c.moveTo(x, y);
    c.lineTo(x + 4, y - 5);
    c.stroke();
  }
}

export function gravestones(
  { c, ellipse, rect }: Brush,
  GRAVES: WorldView["arena"]["graves"],
) {
  for (const g of GRAVES) {
    ellipse(g.x + 2, g.y + 10, 36, 12, "#101b24");
    c.save();
    c.translate(g.x, g.y);
    c.rotate(((g.x % 3) - 1) * 0.08);
    c.fillStyle = "#50626a";
    c.beginPath();
    c.roundRect(-15, -32, 30, 40, [13, 13, 2, 2]);
    c.fill();
    rect(-2, -23, 4, 20, "#263a44");
    rect(-8, -17, 16, 3, "#263a44");
    c.restore();
  }
}

export function obstacles(
  { c, ellipse, rect, text }: Brush,
  WALLS: WorldView["arena"]["walls"],
  SHRINES: WorldView["arena"]["shrines"],
) {
  for (const r of WALLS) {
    ellipse(r.x + r.w / 2, r.y + r.h, 65, 14, "#111a24");
    rect(r.x, r.y, r.w, r.h, "#263843");
    rect(r.x, r.y, r.w, 9, "#718086");
    for (let x = r.x + 4; x < r.x + r.w; x += 27)
      rect(x, r.y + 17, 23, 2, "#445962");
  }
  for (const s of SHRINES) {
    c.shadowColor = "#e3c077";
    c.shadowBlur = 25;
    ellipse(s.x, s.y, 49, 27, "#b18b4240");
    c.shadowBlur = 0;
    ellipse(s.x, s.y, 46, 23, "#46514f");
    ellipse(s.x, s.y - 3, 37, 18, "#101d29");
    c.strokeStyle = "#e5c581";
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(s.x, s.y - 3, 37, 18, 0, 0, Math.PI * 2);
    c.stroke();
    rect(s.x - 25, s.y - 66, 50, 37, "#384c50");
    c.fillStyle = "#9affd3";
    c.shadowColor = "#87ffc7";
    c.shadowBlur = 22;
    c.beginPath();
    c.moveTo(s.x, s.y - 66);
    c.lineTo(s.x + 15, s.y - 47);
    c.lineTo(s.x, s.y - 31);
    c.lineTo(s.x - 15, s.y - 47);
    c.closePath();
    c.fill();
    c.shadowBlur = 0;
    text("CONTAIN", s.x, s.y + 43, 12, "#e6d294");
    text("HOLD STILL", s.x, s.y + 58, 9, "#a3b6af");
  }
  for (const x of [60, 210, 410, 590, 790, 940])
    for (const y of [117, 564]) {
      rect(x, y, 5, 12, "#c9b692");
      c.shadowColor = "#ffb95c";
      c.shadowBlur = 17;
      ellipse(x + 2, y - 3, 3, 6, "#ffe8ab");
      c.shadowBlur = 0;
    }
}
