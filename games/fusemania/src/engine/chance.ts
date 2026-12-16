import type { PlayContext } from "./player.js";
import { BOO, BOT_SKILL, MARVELOUS, MISS, WINDOWS } from "./rules.js";

/** Fixed domains keep each random draw independent. Changing a salt changes the replay. */
export const SALT = {
  botTiming: 0xb070,
  botMine: 0xb0b0,
  convertTap: 0x4d1e,
  item: 0x17e0,
  fade: 0xfa0e,
  intensity: 0xb411,
  target: 0x0ea5,
} as const;

/** A 32-bit hash of three numbers: the engine's only source of chance, so replay and rollback reproduce it. */
export function hash(a: number, b: number, c: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ b, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h ^ c, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x27d4eb2f) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/** A bot's judgment of a note, and how far off it "pressed". */
export function botPlay(
  ctx: PlayContext,
  id: number,
): [judgment: number, off: number] {
  const roll = hash(ctx.seed, id, SALT.botTiming + ctx.slot);
  let pick = roll % 1000;
  for (let judgment = MARVELOUS; judgment <= BOO; judgment++) {
    if (pick < BOT_SKILL[judgment]!) {
      const inner = judgment === MARVELOUS ? 0 : WINDOWS[judgment - 1]!,
        span = WINDOWS[judgment]! - inner;
      const off = inner + ((roll >>> 10) % (span + 1));
      return [judgment, (roll >>> 20) & 1 ? off : -off];
    }
    pick -= BOT_SKILL[judgment]!;
  }
  return [MISS, 0];
}

/** A bot walks into about a quarter of the mines thrown at it. */
export function botHitsMine(ctx: PlayContext, id: number): boolean {
  return hash(ctx.seed, id, SALT.botMine + ctx.slot) % 100 < 25;
}
