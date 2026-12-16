import { FESTIVAL } from "./data/events.js";
import { ITEMS } from "./data/items.js";
import { scratch } from "./credit.js";
import { buyUsed, pawn, redeem } from "./resale.js";
import { FRESHCO, RESALE } from "./data/places.js";
import { shelfPrice } from "./economy.js";
import { type FuseLaneRoom } from "./room.js";
import {
  DRINK_HAPPY,
  FUN_HAPPY,
  GROCERY_HAPPY,
  MEAL_HAPPY,
  addHappiness,
  hoursLeft,
  owns,
  say,
  spendHours,
  type PlayerState,
} from "./state.js";
import { type Activity, pay } from "./activity.js";

export function scratchTicket({ room, player, place }: Activity): void {
  if (place !== FRESHCO) return;
  return scratch(room, player);
}

export function sellUsed({ room, player, place, a }: Activity): void {
  if (place !== RESALE) return;
  return pawn(player, a, room.week);
}

export function redeemUsed({ player, place, a }: Activity): void {
  if (place !== RESALE) return;
  return redeem(player, a);
}

export function purchaseUsed({ room, player, place, a, b }: Activity): void {
  if (place !== RESALE) return;
  return buyUsed(room, player, a, b);
}

function purchaseRefusal(
  player: PlayerState,
  item: (typeof ITEMS)[number],
): string | undefined {
  if (item.durable && (player.durables[item.durable]?.n ?? 0) > 0)
    return "You already own one.";
  if (item.kind === "fun" && (player.flags & FUN_HAPPY) !== 0)
    return "You already had your night out this week.";
  if (item.hours && hoursLeft(player) < item.hours)
    return `That takes ${item.hours} hours. Not enough left this week.`;
  // Without a fridge more than a week of groceries spoils on Monday: the shop won't sell what can only be wasted.
  if (item.kind === "groceries" && item.weeks! > 1 && !owns(player, "fridge"))
    return "That needs a fridge. MegaMart sells them.";
}

export function buy(activity: Activity): void {
  const { room, player, place, a: index } = activity;
  const item = ITEMS[index];
  if (!item || item.place !== place) return;
  const refusal = purchaseRefusal(player, item);
  if (refusal) return say(player, refusal, true);
  const price = shelfPrice(room.economy, item);
  if (!pay(activity, price, item.category)) return;
  if (item.hours) spendHours(player, item.hours);
  const happy = receiveItem(room, player, item, price);
  addHappiness(player, happy);
  say(
    player,
    `${item.name}: -$${price}${happy > 0 ? `, +${happy} happiness` : happy < 0 ? `, ${happy} happiness. Regret` : ""}.`,
    happy < 0,
  );
}

function receiveItem(
  room: FuseLaneRoom,
  player: PlayerState,
  item: (typeof ITEMS)[number],
  price: number,
): number {
  let happy = 0;
  switch (item.kind) {
    case "groceries":
      player.groceries += item.weeks!;
      if ((player.flags & GROCERY_HAPPY) === 0) {
        player.flags |= GROCERY_HAPPY;
        happy = item.happy;
      }
      break;
    case "meal":
      // One meal feeds one week; a second one does not stack (the original's Astro Chicken did by accident).
      player.meal = 1;
      if (item.happy && (player.flags & MEAL_HAPPY) === 0) {
        player.flags |= MEAL_HAPPY;
        happy = item.happy;
      }
      break;
    case "fun":
      if ((player.flags & FUN_HAPPY) === 0) {
        player.flags |= FUN_HAPPY;
        happy = item.happy * (room.economy.event === FESTIVAL ? 2 : 1);
      }
      break;
    case "drink":
      if ((player.flags & DRINK_HAPPY) === 0) {
        player.flags |= DRINK_HAPPY;
        happy = item.happy;
      }
      break;
    case "clothes":
      player.clothes[item.level!]! += item.weeks!;
      happy = item.happy;
      break;
    case "durable": {
      const first = player.durables[item.durable!] === undefined;
      player.durables[item.durable!] = {
        n: 1,
        paid: price,
        cheap: item.cheap === true,
      };
      if (first) happy = item.happy;
      break;
    }
    case "joke":
      happy = item.happy;
      break;
  }
  return happy;
}
