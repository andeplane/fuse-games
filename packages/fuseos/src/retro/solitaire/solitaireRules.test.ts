import { card, T0, WASTE, strip, sequence } from "../../__mocks__/solitaire";
import type { SolitaireOptions, SolitaireState } from "./solitaireRules";
import {
  ACE,
  DEFAULT_OPTIONS,
  KING,
  VEGAS_STAKE,
  canRecycle,
  cardName,
  deal,
  draw,
  isRed,
  orderedDeck,
  scoreText,
  shuffle,
  solitaireReducer,
  tick,
  undo,
} from "./solitaireRules";
describe(cardName.name, () => {
  it("names aces, numbers and court cards with their suit", () => {
    expect(cardName(card("S", ACE))).toBe("Ace of spades");
    expect(cardName(card("H", 10))).toBe("10 of hearts");
    expect(cardName(card("D", KING))).toBe("King of diamonds");
  });
});

describe(isRed.name, () => {
  it("colours hearts and diamonds red, clubs and spades black", () => {
    expect(isRed("H")).toBe(true);
    expect(isRed("D")).toBe(true);
    expect(isRed("C")).toBe(false);
    expect(isRed("S")).toBe(false);
  });
});

describe(shuffle.name, () => {
  it("keeps every card exactly once and depends on the injected random", () => {
    const deck = orderedDeck();
    expect(deck).toHaveLength(52);
    const shuffled = shuffle(deck, sequence());
    expect(shuffled).toHaveLength(52);
    expect(new Set(shuffled.map((c) => c.suit + c.rank)).size).toBe(52);
    expect(shuffled).not.toEqual(deck);
    expect(shuffle(deck, () => 0)).not.toEqual(shuffled);
    expect(shuffle(deck, () => 0.999999)).toEqual(deck);
  });
});

describe(deal.name, () => {
  it("lays out seven columns of one to seven cards with the top face up and 24 on the stock", () => {
    const state = deal(DEFAULT_OPTIONS, sequence());
    expect(state.tableau.map((pile) => pile.length)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    state.tableau.forEach((pile) => {
      pile.forEach((c, i) => expect(c.faceUp).toBe(i === pile.length - 1));
    });
    expect(state.stock).toHaveLength(24);
    expect(state.stock.every((c) => !c.faceUp)).toBe(true);
    expect(state.waste).toEqual([]);
    expect(state.foundations).toEqual([[], [], [], []]);
    expect(state.status).toBe("ready");
    expect(state.score).toBe(0);
    expect(state.elapsed).toBe(0);
  });

  it("starts Vegas games 52 dollars down and keeps the chosen card back", () => {
    const state = deal({ ...DEFAULT_OPTIONS, scoring: "vegas" }, sequence(), 7);
    expect(state.score).toBe(VEGAS_STAKE);
    expect(state.cardBack).toBe(7);
    expect(scoreText(state)).toBe("$-52");
  });
});

describe(draw.name, () => {
  it("turns three cards onto the waste, the last drawn on top, and starts the clock", () => {
    const state = deal(DEFAULT_OPTIONS, sequence());
    const drawn = state.stock.slice(-3);
    expect(drawn).toHaveLength(3);
    const next = draw(state, T0);
    expect(next.stock).toHaveLength(21);
    expect(next.waste.map(strip)).toEqual([...drawn].reverse().map(strip));
    expect(next.waste.every((x) => x.faceUp)).toBe(true);
    expect(next.fanned).toBe(3);
    expect(next.status).toBe("playing");
    expect(next.startedAt).toBe(T0);
  });

  it("turns one card when drawing one and what is left when the stock runs short", () => {
    const state = deal({ ...DEFAULT_OPTIONS, draw: 1 }, sequence());
    expect(draw(state, T0).waste).toHaveLength(1);
    const short: SolitaireState = {
      ...deal(DEFAULT_OPTIONS, sequence()),
      stock: state.stock.slice(0, 2),
    };
    const next = draw(short, T0);
    expect(next.waste).toHaveLength(2);
    expect(next.fanned).toBe(2);
    expect(next.stock).toEqual([]);
  });

  it("puts the waste back on the stock face down in order when the stock is empty", () => {
    let state = deal(
      { ...DEFAULT_OPTIONS, draw: 1, scoring: "none" },
      sequence(),
    );
    const order = [...state.stock].reverse().map(strip);
    for (let i = 0; i < 24; i += 1) state = draw(state, T0);
    expect(state.stock).toEqual([]);
    expect(state.waste.map(strip)).toEqual(order);
    const recycled = draw(state, T0);
    expect(recycled.waste).toEqual([]);
    expect(recycled.stock.every((c) => !c.faceUp)).toBe(true);
    expect(recycled.stock.map(strip)).toEqual([...order].reverse());
    expect(recycled.passes).toBe(1);
    expect(draw(recycled, T0).waste.map(strip)).toEqual([order[0]]);
  });

  it("charges 100 per pass drawing one and 20 from the fifth pass drawing three in Standard scoring", () => {
    const base = {
      ...deal(DEFAULT_OPTIONS, sequence()),
      score: 500,
      stock: [],
      waste: [card("S", 5, true)],
    };
    expect(
      draw({ ...base, options: { ...DEFAULT_OPTIONS, draw: 1 } }, T0).score,
    ).toBe(400);
    expect(draw({ ...base, passes: 2 }, T0).score).toBe(500);
    expect(draw({ ...base, passes: 3 }, T0).score).toBe(480);
    expect(
      draw({ ...base, options: { ...DEFAULT_OPTIONS, draw: 1 }, score: 30 }, T0)
        .score,
    ).toBe(0);
  });

  it("limits Vegas to one pass drawing one and three passes drawing three", () => {
    const vegas: SolitaireOptions = { draw: 1, scoring: "vegas", timed: false };
    const base = {
      ...deal(vegas, sequence()),
      stock: [],
      waste: [card("S", 5, true)],
    };
    expect(canRecycle(base)).toBe(false);
    expect(draw(base, T0)).toBe(base);
    const three = { ...base, options: { ...vegas, draw: 3 as const } };
    expect(canRecycle(three)).toBe(true);
    expect(canRecycle({ ...three, passes: 1 })).toBe(true);
    expect(canRecycle({ ...three, passes: 2 })).toBe(false);
    expect(canRecycle({ ...three, waste: [] })).toBe(false);
  });

  it("does nothing once the game is won", () => {
    const state = {
      ...deal(DEFAULT_OPTIONS, sequence()),
      status: "won" as const,
    };
    expect(draw(state, T0)).toBe(state);
  });
});

describe(tick.name, () => {
  it("counts whole seconds while playing and takes two points every ten seconds in timed Standard games", () => {
    const state = { ...draw(deal(DEFAULT_OPTIONS, sequence()), T0), score: 50 };
    expect(tick(state, T0 + 900)).toBe(state);
    const nine = tick(state, T0 + 9500);
    expect(nine.elapsed).toBe(9);
    expect(nine.score).toBe(50);
    const twenty = tick(nine, T0 + 21000);
    expect(twenty.elapsed).toBe(21);
    expect(twenty.score).toBe(46);
    expect(twenty.penalties).toBe(2);
    expect(tick(twenty, T0 + 22000).score).toBe(46);
  });

  it("ignores the clock before the first move, when untimed, in Vegas and after winning", () => {
    const ready = deal(DEFAULT_OPTIONS, sequence());
    expect(tick(ready, T0 + 5000)).toBe(ready);
    const untimed = draw(
      deal({ ...DEFAULT_OPTIONS, timed: false }, sequence()),
      T0,
    );
    expect(tick(untimed, T0 + 5000)).toBe(untimed);
    const vegas = draw(
      deal({ ...DEFAULT_OPTIONS, scoring: "vegas" }, sequence()),
      T0,
    );
    expect(tick(vegas, T0 + 15000).score).toBe(VEGAS_STAKE);
    expect(tick(vegas, T0 + 15000).elapsed).toBe(15);
    const won = { ...draw(ready, T0), status: "won" as const };
    expect(tick(won, T0 + 5000)).toBe(won);
  });
});

describe(undo.name, () => {
  it("takes back the last move only, once", () => {
    const state = deal(DEFAULT_OPTIONS, sequence());
    const drawn = draw(state, T0);
    const twice = draw(drawn, T0);
    const undone = undo(twice);
    expect(undone.waste).toEqual(drawn.waste);
    expect(undone.previous).toBeUndefined();
    expect(undo(undone)).toBe(undone);
    expect(undo(state)).toBe(state);
  });
});

describe(solitaireReducer.name, () => {
  it("forwards every action and redeals with new options or the same card back", () => {
    const state = deal(DEFAULT_OPTIONS, sequence(), 3);
    expect(
      solitaireReducer(state, { type: "draw", now: T0 }).waste,
    ).toHaveLength(3);
    const options: SolitaireOptions = {
      draw: 1,
      scoring: "none",
      timed: false,
    };
    const redealt = solitaireReducer(state, {
      type: "setOptions",
      options,
      random: sequence(),
    });
    expect(redealt.options).toEqual(options);
    expect(redealt.cardBack).toBe(3);
    expect(
      solitaireReducer(state, { type: "setCardBack", cardBack: 9 }).cardBack,
    ).toBe(9);
    const dealt = solitaireReducer(draw(state, T0), {
      type: "deal",
      random: sequence(7),
    });
    expect(dealt.waste).toEqual([]);
    expect(dealt.status).toBe("ready");
    expect(solitaireReducer(draw(state, T0), { type: "undo" }).waste).toEqual(
      [],
    );
    expect(
      solitaireReducer(draw(state, T0), { type: "tick", now: T0 + 3000 })
        .elapsed,
    ).toBe(3);
    const withAce = { ...state, waste: [card("H", ACE, true)], fanned: 1 };
    expect(
      solitaireReducer(withAce, { type: "autoMove", from: WASTE, now: T0 })
        .foundations[0],
    ).toHaveLength(1);
    expect(
      solitaireReducer(withAce, {
        type: "move",
        from: WASTE,
        count: 1,
        to: { pile: "foundation", index: 2 },
        now: T0,
      }).foundations[2],
    ).toHaveLength(1);
  });
});
