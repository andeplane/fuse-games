import { type FuseLaneView } from "../game/game.js";
import { ACT } from "../game/rules.js";
import { type PlayerState } from "../game/state.js";
import { type Card } from "./screen-model.js";

export const actEntry = (
  view: FuseLaneView,
  place: number,
  action: number,
  a = 0,
  b = 0,
): unknown[] => [ACT, view.week, place, action, a, b];

export function card(
  fields: Partial<Card> & Pick<Card, "key" | "title">,
): Card {
  return {
    detail: "",
    price: "",
    hours: "",
    icon: "",
    enabled: true,
    note: "",
    ...fields,
  };
}

export const cashRequired = "Not enough cash";

export function pricedOffer(
  { cash }: Pick<PlayerState, "cash">,
  price: number,
  blocked = "",
) {
  return {
    enabled: !blocked && cash >= price,
    note: blocked || (cash < price ? cashRequired : ""),
  };
}

export const amountOffers = (
  balance: number,
  steps: readonly number[],
): number[] =>
  balance > 0 ? [...steps.filter((amount) => amount < balance), balance] : [];
