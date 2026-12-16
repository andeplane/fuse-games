import type {
  Card,
  Location,
  SolitaireState,
  Suit,
} from "../retro/solitaire/solitaireRules";
import { deal, DEFAULT_OPTIONS, KING } from "../retro/solitaire/solitaireRules";
export const T0 = Date.UTC(1998, 5, 25, 12, 0, 0);
export const STOCK: Location = { pile: "stock", index: 0 };
export const WASTE: Location = { pile: "waste", index: 0 };
export function card(suit: Suit, rank: number, faceUp = true): Card {
  return { suit, rank, faceUp };
}

export function strip(c: Card): Card {
  return { suit: c.suit, rank: c.rank, faceUp: true };
}

export function sequence(seed = 1): () => number {
  let value = seed;
  return () => {
    value = (value * 9301 + 49297) % 233280;
    return value / 233280;
  };
}

export function withTableau(
  state: SolitaireState,
  index: number,
  cards: Card[],
): SolitaireState {
  return {
    ...state,
    tableau: state.tableau.map((pile, i) => (i === index ? cards : pile)),
  };
}

/** Every card on the foundations except the king of spades, which sits on the waste. */
export function almostWon(): SolitaireState {
  const foundations = (["C", "D", "H", "S"] as const).map((suit) =>
    Array.from({ length: suit === "S" ? 12 : 13 }, (_, i) => card(suit, i + 1)),
  );
  return {
    ...deal(DEFAULT_OPTIONS, sequence()),
    status: "playing",
    stock: [],
    waste: [card("S", KING)],
    fanned: 1,
    foundations,
    tableau: [[], [], [], [], [], [], []],
  };
}
