import {
  scriptedRandom as scripted,
  seededRandom,
} from "../../__mocks__/seededRandom";
import {
  CAMERA_DISTANCE,
  cameraPosition,
  dissolveBlocksPerFrame,
  dissolveGrid,
  dissolveOrder,
  pipeCount,
  sceneLifetimeMs,
} from "./pipesModel";
describe("scenes", () => {
  it("counts pipes, scene lifetimes and camera angles like the original", () => {
    expect(pipeCount(scripted([0.5]), false)).toBe(1);
    expect(pipeCount(scripted([0.5]), true)).toBe(2);
    expect(pipeCount(scripted([0.05]), true)).toBe(3);
    expect(sceneLifetimeMs(scripted([0]))).toBe(16000);
    expect(sceneLifetimeMs(scripted([1]))).toBe(24000);
    expect(sceneLifetimeMs(scripted([0.5]), [2, 4])).toBe(3000);
    expect(cameraPosition(scripted([0.2]))).toEqual([0, 0, CAMERA_DISTANCE]);
    const rotated = cameraPosition(scripted([0.9, 1, 0.5, 0.5]));
    // A quarter turn about the x axis leaves the x-axis vector where it was.
    expect(rotated[0]).toBeCloseTo(CAMERA_DISTANCE);
    const rng = seededRandom(3);
    for (let index = 0; index < 50; index += 1) {
      const position = cameraPosition(rng);
      expect(Math.hypot(...position)).toBeCloseTo(CAMERA_DISTANCE, 5);
    }
    // A degenerate (all-zero) axis falls back to x rather than NaN.
    const degenerate = cameraPosition(scripted([0.9, 0.5, 0.5, 0.5]));
    expect(degenerate.every(Number.isFinite)).toBe(true);
  });

  it("dissolves every block once, in blocks of about twenty pixels, finishing in two seconds", () => {
    expect(dissolveGrid(1024, 768)).toEqual({ columns: 52, rows: 39 });
    expect(dissolveGrid(0, 0)).toEqual({ columns: 1, rows: 1 });
    const order = dissolveOrder(seededRandom(9), 4, 3);
    expect(order).toHaveLength(12);
    expect(
      new Set(order.map((cell) => `${cell.column},${cell.row}`)).size,
    ).toBe(12);
    expect(order.every((cell) => cell.column < 4 && cell.row < 3)).toBe(true);
    expect(dissolveBlocksPerFrame(2028, 2)).toBe(16);
    expect(dissolveBlocksPerFrame(1, 2)).toBe(1);
  });
});
