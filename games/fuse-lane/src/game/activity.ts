import { WEEK_UNITS } from "./basics.js";
import { PLACES } from "./data/places.js";
import { type FuseLaneRoom } from "./room.js";
import { say, type PlayerState } from "./state.js";

export interface Activity {
  room: FuseLaneRoom;
  player: PlayerState;
  place: number;
  action: number;
  a: number;
  b: number;
}

export const busy = (player: PlayerState) =>
  player.done || player.time >= WEEK_UNITS;

/** Charges the player and credits both city spending and the company behind this place. */
export function pay(
  { room, player, place }: Activity,
  amount: number,
  category: number,
): boolean {
  if (player.cash < amount) {
    say(player, `You need $${amount}. You have $${player.cash}.`, true);
    return false;
  }
  player.cash -= amount;
  room.economy.spend[category]! += amount;
  const company = PLACES[place]!.company;
  if (company >= 0) room.economy.companies[company]!.spend += amount;
  return true;
}
