import type { Cue } from "./cues.js";
import {
  DANGER,
  INK,
  PIXEL_FONT,
  TEXT,
  WHITE,
  hexA,
  laneColor,
} from "./palette.js";
import { BOARD_WIDTH, clamp01, ink, riderLabel } from "./board-text.js";
interface Banner {
  text: string;
  sub: string;
  color: string;
  at: number;
  ms: number;
}

type Say = (text: string, sub: string, color: string, ms: number) => void;
function roundBanner(
  cue: Extract<Cue, { kind: "round" }>,
  say: Say,
  { names, neutral }: { names: readonly string[]; neutral: string },
) {
  const who = cue.winners.map((slot) => riderLabel(names, slot));
  if (cue.reason === "time")
    say("TIME!", `${who.join(" · ")} DRAW THE ROUND`, neutral, 2600);
  else if (cue.reason === "wipe")
    say("DOUBLE KO", `${who.join(" · ")} DRAW THE ROUND`, DANGER, 2600);
  else if (cue.winners.length === 1)
    say(who[0]!, "LAST ONE STANDING", laneColor(cue.winners[0]!), 2600);
}

function paintBanner(
  c: CanvasRenderingContext2D,
  banner: Banner,
  { age, overlay, calm }: { age: number; overlay: boolean; calm: boolean },
) {
  const x = BOARD_WIDTH / 2;
  const y = overlay ? 176 : 170;
  const pop = calm ? 1 : 1 + 0.5 * Math.max(0, 1 - age / 160);
  const alpha = clamp01((banner.ms - age) / 250);
  c.textAlign = "center";
  c.font = `${Math.round((banner.text.length > 9 ? 34 : 56) * pop)}px ${PIXEL_FONT}`;
  if (overlay) {
    c.globalAlpha = alpha;
    c.lineJoin = "round";
    c.lineWidth = 10;
    c.strokeStyle = hexA(INK, 0.85);
    c.strokeText(banner.text, x, y);
    c.fillStyle = banner.color;
  } else {
    c.fillStyle = hexA(INK, 0.7 * alpha);
    c.fillText(banner.text, x + 4, y + 4);
    c.fillStyle = hexA(banner.color, alpha);
  }
  c.fillText(banner.text, x, y);
  if (banner.sub) {
    c.font = `12px ${PIXEL_FONT}`;
    if (overlay) ink(c, banner.sub, x, y + 32, TEXT);
    else {
      c.fillStyle = hexA(TEXT, alpha);
      c.fillText(banner.sub, x, y + 32);
    }
  }
  if (overlay) c.globalAlpha = 1;
}
export function createRoundBanner(calm: boolean, style: "classic" | "overlay") {
  const overlay = style === "overlay";
  const neutral = overlay ? WHITE : TEXT;
  let banner: Banner | undefined;
  return {
    react(
      cues: readonly Cue[],
      round: number,
      now: number,
      names: readonly string[],
      goColor: string,
    ) {
      const say = (text: string, sub: string, color: string, ms: number) => {
        banner = { text, sub, color, at: now, ms };
      };
      for (const cue of cues) {
        switch (cue.kind) {
          case "count":
            if (cue.seconds > 0)
              say(String(cue.seconds), `ROUND ${round}`, neutral, 900);
            break;
          case "go":
            say("GO!", "", goColor, 700);
            break;
          case "round":
            roundBanner(cue, say, { names, neutral });
            break;
        }
      }
    },
    draw(c: CanvasRenderingContext2D, now: number) {
      if (!banner) return;
      const age = now - banner.at;
      if (age > banner.ms) {
        banner = undefined;
        return;
      }
      paintBanner(c, banner, { age, overlay, calm });
    },
  };
}
