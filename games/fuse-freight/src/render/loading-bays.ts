import { DEPOT, hexA, seatColor } from "./palette.js";
import {
  blit,
  createSprites,
  roundRect,
  type MakeSurface,
  type Paint,
  type Sprites,
} from "./sprites.js";
const FONT = "'Press Start 2P', monospace";

export interface Bay {
  slot: number;
  /** A train is parked here: the seat is taken. */
  taken: boolean;
  you: boolean;
}

/** The lobby's loading bays, 480×190 logical: numbered doors, one train in each taken bay. */
export function createBays(g: Paint, make: MakeSurface) {
  const sprites = createSprites(make);
  return {
    draw(bays: readonly Bay[], time: number): void {
      const W = 480,
        H = 190;
      g.fillStyle = DEPOT.night;
      g.fillRect(0, 0, W, H);
      g.fillStyle = DEPOT.floor;
      g.fillRect(0, 70, W, H - 70);
      for (let x = 0; x < W; x += 24) {
        g.fillStyle = "rgba(0,0,0,0.25)";
        g.fillRect(x, 70, 1, H - 70);
      }
      const width = W / 5;

      bays.forEach((bay, index) =>
        paintBay(g, sprites, { bay, index, width, time, height: H }),
      );
    },
  };
}
interface BayFrame {
  bay: Bay;
  index: number;
  width: number;
  time: number;
  height: number;
}
function paintBay(g: Paint, sprites: Sprites, frame: BayFrame) {
  const { bay, index, width, height: H } = frame;
  const x = index * width,
    color = seatColor(bay.slot);
  // The shed front and its door.
  g.fillStyle = "#1c1826";
  g.fillRect(x + 4, 8, width - 8, 64);
  g.fillStyle = bay.taken ? hexA(DEPOT.lamp, 0.5) : "#0b0d16";
  roundRect(g, x + 14, 30, width - 28, 42, 6);
  g.fill();
  g.strokeStyle = DEPOT.brassDark;
  g.lineWidth = 2;
  g.stroke();
  // The number plate.
  g.fillStyle = "#07080e";
  roundRect(g, x + width / 2 - 13, 10, 26, 18, 3);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.stroke();
  g.fillStyle = color;
  g.font = `10px ${FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(String(bay.slot + 1), x + width / 2, 20);
  // The lane painted in front of it.
  g.strokeStyle = hexA(color, bay.taken ? 0.8 : 0.25);
  g.lineWidth = 2;
  g.strokeRect(x + 12, 76, width - 24, H - 84);
  if (bay.taken) {
    drawParkedTrain(g, sprites, frame, { x, color });
  } else {
    g.fillStyle = "#4b5068";
    g.font = `7px ${FONT}`;
    g.fillText("OPEN", x + width / 2, 130);
  }
}
function drawParkedTrain(
  g: Paint,
  sprites: Sprites,
  { bay, index, width, time }: BayFrame,
  { x, color }: { x: number; color: string },
) {
  const bob = Math.sin(time / 400 + index) * 0.6;
  blit(
    g,
    sprites.wagon(bay.slot, index % 4),
    x + width / 2,
    170 + bob,
    -Math.PI / 2,
  );
  blit(
    g,
    sprites.wagon(bay.slot, (index + 2) % 4),
    x + width / 2,
    136 + bob,
    -Math.PI / 2,
  );
  blit(g, sprites.loco(bay.slot), x + width / 2, 97 + bob, -Math.PI / 2);
  const glow = g.createRadialGradient(
    x + width / 2,
    66,
    2,
    x + width / 2,
    66,
    30,
  );
  glow.addColorStop(0, hexA(color, 0.35));
  glow.addColorStop(1, hexA(color, 0));
  g.fillStyle = glow;
  g.fillRect(x + width / 2 - 30, 36, 60, 60);
  if (bay.you) {
    g.fillStyle = "#ffffff";
    g.font = `7px ${FONT}`;
    g.fillText("YOU", x + width / 2, 40);
  }
}
