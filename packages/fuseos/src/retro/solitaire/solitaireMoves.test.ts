import {
  card,
  T0,
  STOCK,
  WASTE,
  strip,
  sequence,
  withTableau,
  almostWon,
} from "../../__mocks__/solitaire";
import type { Location } from "./solitaireRules";
import {
  ACE,
  DEFAULT_OPTIONS,
  KING,
  autoMove,
  canDrop,
  deal,
  foundationFor,
  isWon,
  liftable,
  move,
} from "./solitaireRules";
describe(liftable.name, () => {
  it("lifts face up runs from a column, only the top of waste and foundations, nothing from the stock", () => {
    const state = withTableau(deal(DEFAULT_OPTIONS, sequence()), 0, [
      card("S", 9, false),
      card("H", 8),
      card("C", 7),
    ]);
    expect(
      liftable(state, { pile: "tableau", index: 0 }, 2).map(strip),
    ).toEqual([card("H", 8), card("C", 7)]);
    expect(liftable(state, { pile: "tableau", index: 0 }, 3)).toEqual([]);
    expect(liftable(state, { pile: "tableau", index: 0 }, 4)).toEqual([]);
    expect(liftable(state, STOCK, 1)).toEqual([]);
    const withWaste = {
      ...state,
      waste: [card("D", 2, true), card("D", 3, true)],
    };
    expect(liftable(withWaste, WASTE, 1).map(strip)).toEqual([card("D", 3)]);
    expect(liftable(withWaste, WASTE, 2)).toEqual([]);
  });
});

describe(canDrop.name, () => {
  const state = deal(DEFAULT_OPTIONS, sequence());

  it("builds foundations up by suit from the ace, one card at a time", () => {
    const empty: Location = { pile: "foundation", index: 0 };
    expect(canDrop(state, [card("S", ACE)], empty)).toBe(true);
    expect(canDrop(state, [card("S", 2)], empty)).toBe(false);
    const withAce = {
      ...state,
      foundations: [[card("S", ACE, true)], [], [], []],
    };
    expect(canDrop(withAce, [card("S", 2)], empty)).toBe(true);
    expect(canDrop(withAce, [card("H", 2)], empty)).toBe(false);
    expect(canDrop(withAce, [card("S", 2), card("S", 3)], empty)).toBe(false);
  });

  it("builds columns down in alternating colours and only kings on empty columns", () => {
    const column = withTableau(state, 0, [card("H", 8, true)]);
    const target: Location = { pile: "tableau", index: 0 };
    expect(canDrop(column, [card("S", 7)], target)).toBe(true);
    expect(canDrop(column, [card("S", 7), card("D", 6)], target)).toBe(true);
    expect(canDrop(column, [card("D", 7)], target)).toBe(false);
    expect(canDrop(column, [card("S", 6)], target)).toBe(false);
    const empty = withTableau(state, 0, []);
    expect(canDrop(empty, [card("C", KING)], target)).toBe(true);
    expect(canDrop(empty, [card("C", 5)], target)).toBe(false);
    expect(canDrop(empty, [], target)).toBe(false);
    expect(canDrop(empty, [card("C", 5)], STOCK)).toBe(false);
    expect(canDrop(empty, [card("C", 5)], WASTE)).toBe(false);
  });
});

describe(move.name, () => {
  it("scores waste to column 5, anything to a foundation 10 and a turned card 5, and refuses illegal moves", () => {
    let state = withTableau(deal(DEFAULT_OPTIONS, sequence()), 0, [
      card("S", 9, false),
      card("H", 8),
    ]);
    state = withTableau(state, 1, [card("S", 8)]);
    state = { ...state, waste: [card("C", 7)], fanned: 1 };
    const toColumn = move(state, WASTE, 1, { pile: "tableau", index: 0 }, T0);
    expect(toColumn.tableau[0]?.map(strip)).toEqual([
      card("S", 9),
      card("H", 8),
      card("C", 7),
    ]);
    expect(toColumn.waste).toEqual([]);
    expect(toColumn.score).toBe(5);
    expect(toColumn.status).toBe("playing");

    const illegal = move(state, WASTE, 1, { pile: "tableau", index: 1 }, T0);
    expect(illegal).toBe(state);

    const withAce = withTableau(state, 1, [
      card("D", 4, false),
      card("H", ACE),
    ]);
    const toFoundation = move(
      withAce,
      { pile: "tableau", index: 1 },
      1,
      { pile: "foundation", index: 2 },
      T0,
    );
    expect(toFoundation.foundations[2]?.map(strip)).toEqual([card("H", ACE)]);
    // The four of diamonds is turned over: 10 for the foundation plus 5 for the turn.
    expect(toFoundation.tableau[1]).toEqual([card("D", 4, true)]);
    expect(toFoundation.score).toBe(15);
  });

  it("moves whole runs between columns and charges 15 for taking a card back off a foundation", () => {
    let state = withTableau(deal(DEFAULT_OPTIONS, sequence()), 0, [
      card("S", 9, true),
      card("H", 8, true),
      card("C", 7, true),
    ]);
    state = withTableau(state, 1, [card("D", 10, true)]);
    const run = move(
      state,
      { pile: "tableau", index: 0 },
      3,
      { pile: "tableau", index: 1 },
      T0,
    );
    expect(run.tableau[1]?.map(strip)).toEqual([
      card("D", 10),
      card("S", 9),
      card("H", 8),
      card("C", 7),
    ]);
    expect(run.tableau[0]).toEqual([]);
    expect(run.score).toBe(0);

    const withFoundation = {
      ...withTableau(state, 1, [card("H", 3)]),
      score: 100,
      foundations: [[card("S", ACE), card("S", 2)], [], [], []],
    };
    const back = move(
      withFoundation,
      { pile: "foundation", index: 0 },
      1,
      { pile: "tableau", index: 1 },
      T0,
    );
    expect(back.score).toBe(85);
    expect(back.foundations[0]?.map(strip)).toEqual([card("S", ACE)]);
    // Vegas pays 5 per foundation card and takes it back.
    const vegas = {
      ...withFoundation,
      options: { ...DEFAULT_OPTIONS, scoring: "vegas" as const },
      score: -40,
    };
    expect(
      move(
        vegas,
        { pile: "foundation", index: 0 },
        1,
        { pile: "tableau", index: 1 },
        T0,
      ).score,
    ).toBe(-45);
    expect(
      move(
        { ...vegas, waste: [card("D", 9, true)] },
        WASTE,
        1,
        { pile: "tableau", index: 1 },
        T0,
      ).score,
    ).toBe(-40);
    expect(
      move(
        { ...vegas, waste: [card("H", ACE, true)] },
        WASTE,
        1,
        { pile: "foundation", index: 1 },
        T0,
      ).score,
    ).toBe(-35);
  });

  it("wins when the last card reaches a foundation and adds the time bonus in a timed Standard game", () => {
    const state = { ...almostWon(), startedAt: T0, elapsed: 60, score: 100 };
    const won = move(
      state,
      WASTE,
      1,
      { pile: "foundation", index: 3 },
      T0 + 70000,
    );
    expect(isWon(won)).toBe(true);
    expect(won.status).toBe("won");
    expect(won.elapsed).toBe(70);
    expect(won.score).toBe(100 + 10 + Math.floor(700000 / 70));
    const quick = move(
      { ...state, elapsed: 0 },
      WASTE,
      1,
      { pile: "foundation", index: 3 },
      T0 + 20000,
    );
    expect(quick.score).toBe(110);
    const untimed = move(
      { ...state, options: { ...DEFAULT_OPTIONS, timed: false } },
      WASTE,
      1,
      { pile: "foundation", index: 3 },
      T0 + 70000,
    );
    expect(untimed.score).toBe(110);
  });
});

describe(foundationFor.name, () => {
  it("finds the foundation a top card fits and double click moves it there", () => {
    const state = {
      ...deal(DEFAULT_OPTIONS, sequence()),
      waste: [card("C", ACE, true)],
      fanned: 1,
      foundations: [[card("S", ACE, true)], [], [], []],
    };
    expect(foundationFor(state, WASTE)).toEqual({
      pile: "foundation",
      index: 1,
    });
    expect(
      foundationFor({ ...state, waste: [card("C", 5, true)] }, WASTE),
    ).toBeUndefined();
    expect(foundationFor(state, STOCK)).toBeUndefined();
    const moved = autoMove(state, WASTE, T0);
    expect(moved.foundations[1]?.map(strip)).toEqual([card("C", ACE)]);
    expect(moved.score).toBe(10);
    expect(
      autoMove({ ...state, waste: [card("C", 5, true)] }, WASTE, T0).waste.map(
        strip,
      ),
    ).toEqual([card("C", 5)]);
  });
});
