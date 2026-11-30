import { createAttractGame } from "fuse-netcode";
import { demoCanvas } from "fuse-ui";
import { fuseFrogsGame, DEFAULT_SETTINGS } from "../game/index.js";
import { layoutBoard } from "../render/layout.js";

const AMBER = "#ffb43c",
  CYAN = "#3ce9ff";

/** The menu's background: a bot clearing swarms in the twilight garden, drawn quietly behind the card. */
export function createAttract(host: HTMLElement) {
  const demo = createAttractGame(fuseFrogsGame, DEFAULT_SETTINGS, { bots: 1 });
  const canvas = demoCanvas(host),
    ctx = canvas.getContext("2d")!;
  return {
    advance: demo.advance,
    tick: demo.tick,
    render(now: number) {
      const view = demo.view();
      const run = view.players[0];
      ctx.fillStyle = "#06102a";
      ctx.fillRect(0, 0, 960, 600);
      // A few fireflies drifting at the edges.
      for (let i = 0; i < 14; i++) {
        const x = (i * 197 + now * 0.01 * ((i % 3) + 1)) % 960,
          y = 40 + ((i * 113) % 520) + Math.sin(now / 900 + i) * 10;
        ctx.fillStyle = i % 2 ? "#ffe46b55" : "#b6ff4d44";
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!run) return;
      const layout = layoutBoard({
        count: run.count,
        shape: run.shape,
        layoutSeed: run.layoutSeed,
        width: 640,
        height: 420,
      });
      ctx.save();
      ctx.translate(160, 90);
      layout.frogs.forEach((frog, index) => {
        const cyan = ((run.bits >> index) & 1) === 1;
        const colour = cyan ? CYAN : AMBER;
        ctx.shadowColor = colour;
        ctx.shadowBlur = 24;
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.ellipse(
          frog.x,
          frog.y,
          frog.r * 0.7,
          frog.r * 0.8,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#06102a";
        if (cyan)
          ctx.fillRect(frog.x - 3, frog.y - frog.r * 0.55, 6, frog.r * 1.1);
        else {
          ctx.beginPath();
          ctx.arc(frog.x, frog.y, frog.r * 0.18, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      ctx.restore();
    },
    dispose() {
      canvas.remove();
    },
  };
}
