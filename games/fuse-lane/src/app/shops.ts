import { BUY, BUY_USED, PAWN, REDEEM } from "../game/action-ids.js";
import {
  DURABLES,
  DURABLE_NAMES,
  ITEMS,
  durableName,
} from "../game/data/items.js";
import { shelfPrice } from "../game/economy.js";
import { type FuseLaneView } from "../game/game.js";
import { pawnValue, redeemPrice } from "../game/resale.js";
import { FUN_HAPPY, type PlayerState } from "../game/state.js";
import { type Card, type Section } from "./screen-model.js";
import { actEntry, card, pricedOffer } from "./offers.js";
import { hours, money } from "./labels.js";

// ---- place panels --------------------------------------------------------------------------------------------

export function shopCards(
  view: FuseLaneView,
  me: PlayerState,
  place: number,
): Card[] {
  const economy = view.economy;
  return ITEMS.flatMap((item, index) => {
    if (item.place !== place) return [];
    const price = shelfPrice(economy, item),
      owned =
        item.durable !== undefined && (me.durables[item.durable]?.n ?? 0) > 0,
      firstTime =
        item.durable !== undefined && me.durables[item.durable] === undefined,
      wentOut = item.kind === "fun" && (me.flags & FUN_HAPPY) !== 0,
      needsFridge =
        item.kind === "groceries" &&
        (item.weeks ?? 1) > 1 &&
        (me.durables.fridge?.n ?? 0) === 0;
    return [
      card({
        key: `buy-${index}`,
        title: item.name,
        detail: `${item.effect}${happiness(item, firstTime)}`,
        price: money(price),
        hours: item.hours ? hours(item.hours) : "",
        icon: `icon-${item.icon}`,
        entry: actEntry(view, place, BUY, index),
        ...pricedOffer(
          me,
          price,
          (owned && "Owned") ||
            (wentOut && "Done this week") ||
            (needsFridge && "Needs a fridge") ||
            "",
        ),
      }),
    ];
  });
}

/** An item's picture: its full-price shop card's icon. */
export const durableIcon = (item: number): string =>
  `icon-${ITEMS.find((data) => data.durable === DURABLES[item])?.icon ?? "fridge"}`;

export function secondLife(
  view: FuseLaneView,
  me: PlayerState,
  place: number,
): Section[] {
  const shelf = view.shelf.map((offer, slot) => {
    const id = DURABLES[offer.item]!,
      owned = (me.durables[id]?.n ?? 0) > 0;
    return card({
      key: `used-${slot}-${offer.item}`,
      title: `${DURABLE_NAMES[id]} (used)`,
      detail: "Second-hand: breaks down a bit more often",
      price: money(offer.price),
      icon: durableIcon(offer.item),
      entry: actEntry(view, place, BUY_USED, slot, offer.item),
      ...pricedOffer(me, offer.price, owned ? "You have one" : ""),
    });
  });
  const pawnable = DURABLES.flatMap((id, item) =>
    (me.durables[id]?.n ?? 0) > 0
      ? [
          card({
            key: `pawn-${item}`,
            title: `Pawn your ${durableName(id)}`,
            detail: `Buy it back for ${money(redeemPrice(me.durables[id]!.paid))} within 3 weeks`,
            price: `+${money(pawnValue(me, item))}`,
            icon: durableIcon(item),
            entry: actEntry(view, place, PAWN, item),
            enabled: me.pawned.length < 4,
            note: me.pawned.length >= 4 ? "4 tickets at most" : "",
          }),
        ]
      : [],
  );
  const tickets = me.pawned.map((ticket, index) => {
    const id = DURABLES[ticket.item]!,
      price = redeemPrice(ticket.paid),
      home = (me.durables[id]?.n ?? 0) > 0;
    return card({
      key: `redeem-${index}-${ticket.item}`,
      title: `Redeem your ${durableName(id)}`,
      detail: `Until the end of week ${ticket.due}, then it goes on the shelf`,
      price: money(price),
      icon: durableIcon(ticket.item),
      entry: actEntry(view, place, REDEEM, index),
      ...pricedOffer(me, price, home ? "You have one" : ""),
    });
  });
  return [
    {
      title: "Used goods",
      info: view.shelf.length
        ? "First come, first served: whatever is pawned and never redeemed ends up here."
        : "The shelf is empty. Check back next week.",
      cards: shelf,
    },
    ...(tickets.length ? [{ title: "Your pawn tickets", cards: tickets }] : []),
    {
      title: "Pawn",
      info: pawnable.length
        ? "Quick cash for things you own: 40% of what you paid."
        : "Nothing to pawn: Second Life takes appliances and gadgets.",
      cards: pawnable,
    },
  ];
}
function happiness(item: (typeof ITEMS)[number], firstTime: boolean): string {
  return item.happy > 0 && (item.kind !== "durable" || firstTime)
    ? ` · +${item.happy} ☺`
    : item.happy < 0
      ? ` · ${item.happy} ☺`
      : "";
}
