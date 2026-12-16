import type { CartView, TrainView } from "../engine/view.js";
import { CUT_COOL } from "../engine/view-kit.js";
import { noise } from "./backdrop.js";
import { DEPOT, hexA, seatColor } from "./palette.js";
import { blit, roundRect, type Sprites, type Paint } from "./sprites.js";

export const angleOf = (x: number, y: number) => Math.atan2(y, x);
export const PIXEL_FONT = "'Press Start 2P', monospace";

export function createTrainPainter(g: Paint, sprites: Sprites) {
  const drawCart = cartPainter(g, sprites);
  function drawWagons(train: TrainView, time: number): void {
    const guarded = train.guard > 0 && Math.floor(time / 70) % 2 === 0;
    for (let index = train.wagons.length - 1; index >= 0; index--) {
      const wagon = train.wagons[index]!;
      const angle = angleOf(wagon.hx, wagon.hy);
      g.fillStyle = "rgba(0,0,0,0.38)";
      g.save();
      g.translate(wagon.x + 2, wagon.y + 4);
      g.rotate(angle);
      roundRect(g, -16, -10.5, 32, 21, 5);
      g.fill();
      g.restore();
      blit(
        g,
        sprites.wagon(train.slot, wagon.kind),
        wagon.x,
        wagon.y,
        angle,
        guarded ? 0.55 : 1,
      );
    }
  }

  function drawLoco(train: TrainView, me: string): void {
    const angle = angleOf(train.hx, train.hy);
    g.save();
    g.translate(train.x + 2, train.y + 4);
    g.rotate(angle);
    g.fillStyle = "rgba(0,0,0,0.42)";
    roundRect(g, -23, -12, 48, 24, 6);
    g.fill();
    g.restore();
    if (train.id === me) {
      g.save();
      g.globalCompositeOperation = "lighter";
      const halo = g.createRadialGradient(
        train.x,
        train.y,
        8,
        train.x,
        train.y,
        30,
      );
      halo.addColorStop(0, hexA(seatColor(train.slot), 0.3));
      halo.addColorStop(1, hexA(seatColor(train.slot), 0));
      g.fillStyle = halo;
      g.fillRect(train.x - 30, train.y - 30, 60, 60);
      g.restore();
    }
    blit(g, sprites.loco(train.slot), train.x, train.y, angle);
  }

  function headlight(train: TrainView): void {
    const color = seatColor(train.slot),
      x = train.x + train.hx * 48,
      y = train.y + train.hy * 48;
    const cone = g.createRadialGradient(x, y, 2, x, y, 44);
    cone.addColorStop(0, hexA(color, 0.26));
    cone.addColorStop(0.5, hexA(color, 0.1));
    cone.addColorStop(1, hexA(color, 0));
    g.fillStyle = cone;
    g.fillRect(x - 44, y - 44, 88, 88);
  }

  function label(
    train: TrainView,
    value: string,
    me: string,
    time: number,
  ): void {
    const you = train.id === me,
      y = train.y - 29;
    g.font = `${you ? 9 : 8}px ${PIXEL_FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const width = g.measureText(value).width + 8;
    g.fillStyle = "rgba(6,8,16,0.78)";
    roundRect(g, train.x - width / 2, y - 7, width, 14, 3);
    g.fill();
    g.strokeStyle = seatColor(train.slot);
    g.lineWidth = you ? 1.6 : 1;
    g.stroke();
    g.fillStyle = you ? "#ffffff" : seatColor(train.slot);
    g.fillText(value, train.x, y + 0.5);
    if (train.full) {
      const blink = Math.floor(time / 250) % 2 === 0;
      g.font = `7px ${PIXEL_FONT}`;
      g.fillStyle = blink ? DEPOT.lamp : "#fff3c4";
      g.fillText("FULL", train.x, y - 13);
    }
  }

  return { drawCart, drawWagons, drawLoco, headlight, label };
}

function cartPainter(g: Paint, sprites: Sprites) {
  function drawCart(cart: CartView, time: number, born: number): void {
    const age = Math.min(1, (time - born) / 350),
      drop = 1 + (1 - age) * 0.6,
      turn =
        (noise(cart.id, 17) - 0.5) * 1.4 +
        (cart.vx !== 0 || cart.vy !== 0 ? time / 200 : 0);
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.beginPath();
    g.ellipse(cart.x + 2, cart.y + 4, 16 * drop, 11 * drop, 0, 0, Math.PI * 2);
    g.fill();
    if (cart.cool === 0) {
      const pulse = 0.5 + 0.5 * Math.sin(time / 260 + cart.id);
      g.save();
      g.globalCompositeOperation = "lighter";
      const glow = g.createRadialGradient(
        cart.x,
        cart.y,
        4,
        cart.x,
        cart.y,
        27,
      );
      glow.addColorStop(0, hexA(DEPOT.lamp, 0.22 + pulse * 0.16));
      glow.addColorStop(1, hexA(DEPOT.lamp, 0));
      g.fillStyle = glow;
      g.fillRect(cart.x - 27, cart.y - 27, 54, 54);
      g.restore();
    }
    const cooling = cart.cool > 0;
    blit(
      g,
      sprites.cart(cart.kind),
      cart.x,
      cart.y - (1 - age) * 14,
      turn,
      cooling ? 0.55 + 0.25 * Math.sin(time / 50) : 1,
      drop > 1 ? 1 + (1 - age) * 0.3 : 1,
    );
    if (cooling) {
      // The cooldown as a ring running out: nobody can couple it yet.
      g.strokeStyle = hexA("#ffffff", 0.7);
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(
        cart.x,
        cart.y,
        19,
        -Math.PI / 2,
        -Math.PI / 2 + (Math.PI * 2 * cart.cool) / CUT_COOL,
      );
      g.stroke();
    }
  }

  return drawCart;
}
