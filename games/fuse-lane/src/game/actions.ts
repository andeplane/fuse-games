import * as Action from "./action-ids.js";
import { UNITS_PER_HOUR, WALK_SPEED, WEEK_UNITS } from "./basics.js";
import { PLACES } from "./data/places.js";
import { type FuseLaneRoom } from "./room.js";
import { doorOf, nextStep } from "./streets.js";
import {
  homePlace,
  RELAXED,
  addHappiness,
  say,
  spendHours,
  type PlayerState,
  TRAIL_WALKS,
} from "./state.js";
import { type Activity, busy } from "./activity.js";
import { work, askRaise, quit, gig } from "./employment.js";
import {
  enroll,
  attendClass,
  payRent,
  extend,
  payArrears,
  move,
} from "./housing-and-school.js";
import {
  buy,
  scratchTicket,
  sellUsed,
  redeemUsed,
  purchaseUsed,
} from "./shopping.js";
import { transfer, takeLoan, payLoan, trade } from "./banking.js";

/**
 * Everything a player does during a week: walking Fusetown's streets and the actions inside each place. Each function
 * validates against the room and does nothing (or answers why not) when the action does not apply, so a stale or
 * hostile entry can never corrupt the room.
 */
export * from "./action-ids.js";
export {
  holder,
  missing,
  strength,
  hireOdds,
  resolveApplications,
  appliesAt,
  MAX_SENIORITY,
  seniorityRaise,
} from "./employment.js";

// ---- walking -------------------------------------------------------------------------------------------------

/** Head for `place`: leaves the building you are in; a place you stand at is entered at once. */
export function walkTo(player: PlayerState, place: number): void {
  if (busy(player) || place < 0 || place >= PLACES.length) return;
  if (player.inside === place) return;
  if (player.trail.length < TRAIL_WALKS * 3)
    player.trail.push(player.time, player.pos, place);
  player.inside = -1;
  player.dest = place;
  if (player.pos === doorOf(place)) arrive(player);
}
function arrive(player: PlayerState): void {
  const place = player.dest;
  player.dest = -1;
  if (player.time >= WEEK_UNITS) return;
  player.inside = place;
  spendHours(player, Action.HOURS.enter);
}
/** One log tick of walking: up to `WALK_SPEED` steps along the shortest way through the streets, each a clock unit. */
export function walkTick(player: PlayerState): void {
  if (player.dest < 0 || busy(player)) return;
  const target = doorOf(player.dest);
  for (let step = 0; step < WALK_SPEED && player.pos !== target; step++) {
    if (player.time >= WEEK_UNITS) return;
    player.pos = nextStep(player.pos, player.dest);
    player.time++;
  }
  if (player.pos === target) arrive(player);
}

function relax({ player, place }: Activity): void {
  if (place !== homePlace(player.home)) return;
  player.relax = Math.min(50, player.relax + 3);
  if ((player.flags & RELAXED) === 0) {
    player.flags |= RELAXED;
    addHappiness(player, 2);
  }
  spendHours(player, Action.HOURS.relax);
  return say(player, "Feet up. Rest +3.");
}

/** The week's leftover hours become sleep: one relax press per 6 unused hours, with the relax happiness once. */
export function sleep(player: PlayerState): number {
  const presses = Math.floor(
    (WEEK_UNITS - player.time) / UNITS_PER_HOUR / Action.HOURS.relax,
  );
  if (presses <= 0) return 0;
  player.relax = Math.min(50, player.relax + 3 * presses);
  if ((player.flags & RELAXED) === 0) {
    player.flags |= RELAXED;
    addHappiness(player, 2);
  }
  return presses;
}

const handlers = new Map<number, (activity: Activity) => void>([
  [Action.RELAX, relax],
  [Action.WORK, work],
  [Action.RAISE, askRaise],
  [Action.QUIT, quit],
  [Action.GIG, gig],
  [Action.ENROLL, enroll],
  [Action.CLASS, attendClass],
  [Action.BUY, buy],
  [Action.PAY_RENT, payRent],
  [Action.EXTEND, extend],
  [Action.PAY_ARREARS, payArrears],
  [Action.MOVE, move],
  [Action.DEPOSIT, transfer],
  [Action.WITHDRAW, transfer],
  [Action.BORROW, takeLoan],
  [Action.REPAY, payLoan],
  [Action.SCRATCH, scratchTicket],
  [Action.PAWN, sellUsed],
  [Action.REDEEM, redeemUsed],
  [Action.BUY_USED, purchaseUsed],
  [Action.TRADE_BUY, trade],
  [Action.TRADE_SELL, trade],
]);

/**
 * One action inside a place. `place` must be where the player is; APPLY is not handled here (applications resolve
 * together at the end of the tick, `resolveApplications`).
 */
export function act(
  room: FuseLaneRoom,
  player: PlayerState,
  place: number,
  action: number,
  a: number,
  b: number,
): void {
  if (busy(player) || player.inside !== place) return;
  handlers.get(action)?.({ room, player, place, action, a, b });
}
