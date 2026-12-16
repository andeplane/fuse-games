import type { FuseLaneRoom } from "./room.js";
import { type BotMove, planWeek } from "./bot-plan.js";
import {
  seekJob,
  dress,
  work,
  askRaise,
  climb,
  extraWork,
} from "./bot-jobs.js";
import { payRent, buyFridge, buyFood, study } from "./bot-needs.js";
import { rest, shop, upgradeHome, manageCash, invest } from "./bot-budget.js";

export {
  type BotMove,
  BOT_DELAY,
  BOT_MAX_ACTS,
  BOT_LEVELS,
  BOT_STYLES,
  botStyle,
} from "./bot-plan.js";
export { bestJob } from "./bot-jobs.js";

/** Try each priority in order. A move blocked by time or money leaves the next option open. */
const priorities = [
  seekJob,
  payRent,
  buyFridge,
  buyFood,
  dress,
  work,
  askRaise,
  climb,
  study,
  rest,
  shop,
  upgradeHome,
  manageCash,
  invest,
  extraWork,
];
export function botMove(room: FuseLaneRoom, id: string): BotMove {
  const plan = planWeek(room, id);
  const { player, level, left } = plan;
  // A normal bot dawdles like a person does: the last hours of its week go unplanned (and become sleep).
  if (player.botActs >= level.acts || left <= level.idle)
    return { kind: "end" };
  for (const choose of priorities) {
    const move = choose(plan);
    if (move) return move;
  }
  return { kind: "end" };
}
