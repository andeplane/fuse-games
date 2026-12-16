import {
  scriptedRandom as scripted,
  seededRandom,
} from "../../__mocks__/seededRandom";
import {
  addVec,
  chance,
  chooseFrom,
  DIRECTIONS,
  equalVec,
  GRID_HALF,
  inBounds,
  PipeGrid,
  randomCell,
  randomInteger,
  shuffleInPlace,
  subVec,
} from "./pipesModel";
describe("vectors and the grid", () => {
  it("adds, subtracts, compares and bounds-checks integer cells", () => {
    expect(addVec([1, 2, 3], [1, -1, 0])).toEqual([2, 1, 3]);
    expect(subVec([1, 2, 3], [1, -1, 0])).toEqual([0, 3, 3]);
    expect(equalVec([1, 2, 3], [1, 2, 3])).toBe(true);
    expect(equalVec([1, 2, 3], [1, 2, 4])).toBe(false);
    expect(inBounds([GRID_HALF, -GRID_HALF, 0])).toBe(true);
    expect(inBounds([GRID_HALF + 1, 0, 0])).toBe(false);
    expect(inBounds([0, 0, -3], 2)).toBe(false);
    expect(DIRECTIONS).toHaveLength(6);
    for (const direction of DIRECTIONS)
      expect(
        Math.abs(direction[0]) +
          Math.abs(direction[1]) +
          Math.abs(direction[2]),
      ).toBe(1);
  });

  it("remembers taken cells until cleared", () => {
    const grid = new PipeGrid();
    expect(grid.has([0, 0, 0])).toBe(false);
    grid.take([0, 0, 0]);
    grid.take([0, 0, 0]);
    grid.take([1, 0, 0]);
    expect(grid.has([0, 0, 0])).toBe(true);
    expect(grid.has([0, 0, 1])).toBe(false);
    expect(grid.size).toBe(2);
    grid.clear();
    expect(grid.has([0, 0, 0])).toBe(false);
    expect(grid.size).toBe(0);
  });

  it("picks random cells inside the grid", () => {
    const rng = seededRandom(7);
    for (let index = 0; index < 200; index += 1) {
      const cell = randomCell(rng);
      expect(inBounds(cell)).toBe(true);
      expect(cell.every(Number.isInteger)).toBe(true);
    }
    expect(randomCell(scripted([0]))).toEqual([
      -GRID_HALF,
      -GRID_HALF,
      -GRID_HALF,
    ]);
    expect(randomCell(scripted([0.999]))).toEqual([
      GRID_HALF,
      GRID_HALF,
      GRID_HALF,
    ]);
  });
});

describe("random helpers", () => {
  it("round, compare and choose exactly as the original did", () => {
    expect(randomInteger(scripted([0.5]), 0, 10)).toBe(5);
    expect(chance(scripted([0.1]), 0.2)).toBe(true);
    expect(chance(scripted([0.3]), 0.2)).toBe(false);
    expect(chance(scripted([0]), 0)).toBe(false);
    expect(chooseFrom(scripted([0.99]), ["a", "b", "c"])).toBe("c");
    expect(() => chooseFrom(scripted([0]), [])).toThrow("non-empty");
    const shuffled = shuffleInPlace(seededRandom(1), [1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...shuffled].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(shuffled).not.toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
