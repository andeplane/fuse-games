import {
  scriptedRandom as scripted,
  seededRandom,
} from "../../__mocks__/seededRandom";
import type { Vec3 } from "./pipesModel";
import {
  chooseDirection,
  chooseJoint,
  createPipeState,
  GRID_HALF,
  inBounds,
  isJointStyle,
  JOINT_STYLE_LABELS,
  JOINT_STYLES,
  jointChances,
  PipeGrid,
  randomCell,
  resolveJointStyle,
  stepPipe,
} from "./pipesModel";
describe("direction and joints", () => {
  it("keeps straight half the time when it has a direction, otherwise picks any axis and sign", () => {
    const last: Vec3 = [0, 0, 1];
    expect(chooseDirection(scripted([0.2]), last)).toBe(last);
    expect(chooseDirection(scripted([0.7, 0.4, 0.9]), last)).toEqual([
      0, -1, 0,
    ]);
    expect(chooseDirection(scripted([0.1, 0.2]), undefined)).toEqual([1, 0, 0]);
    expect(chooseDirection(scripted([0.9, 0.7]), undefined)).toEqual([
      0, 0, -1,
    ]);
  });

  it("maps each joint style to the original chances, with teapots only when asked", () => {
    expect(jointChances("ball", true)).toEqual({ teapot: 1 / 200, ball: 1 });
    expect(jointChances("mixed", false)).toEqual({ teapot: 0, ball: 1 / 3 });
    expect(jointChances("elbow", true, 1 / 20)).toEqual({
      teapot: 1 / 20,
      ball: 0,
    });
    expect(chooseJoint(scripted([0.001]), { teapot: 1 / 200, ball: 0 })).toBe(
      "teapot",
    );
    expect(
      chooseJoint(scripted([0.5, 0.2]), { teapot: 1 / 200, ball: 1 / 3 }),
    ).toBe("ball");
    expect(
      chooseJoint(scripted([0.5, 0.9]), { teapot: 1 / 200, ball: 1 / 3 }),
    ).toBe("elbow");
    expect(chooseJoint(scripted([0]), { teapot: 0, ball: 0 })).toBe("elbow");
  });

  it("cycles elbow, ball, mixed across scenes and leaves the fixed styles alone", () => {
    expect(resolveJointStyle("cycle", 0)).toBe("elbow");
    expect(resolveJointStyle("cycle", 1)).toBe("ball");
    expect(resolveJointStyle("cycle", 2)).toBe("mixed");
    expect(resolveJointStyle("cycle", 3)).toBe("elbow");
    expect(resolveJointStyle("ball", 5)).toBe("ball");
    expect(JOINT_STYLES).toEqual(["elbow", "ball", "mixed", "cycle"]);
    for (const style of JOINT_STYLES) {
      expect(isJointStyle(style)).toBe(true);
      expect(JOINT_STYLE_LABELS[style]).not.toBe("");
    }
    expect(isJointStyle("torus")).toBe(false);
    expect(isJointStyle(1)).toBe(false);
  });
});

describe("stepPipe", () => {
  const chances = { teapot: 0, ball: 1 };

  it("takes the next free cell, records the path and joints only where it turns", () => {
    const grid = new PipeGrid();
    const state = createPipeState([0, 0, 0]);
    grid.take(state.current);
    // No previous direction: axis x, positive. No joint on the first segment.
    expect(stepPipe(scripted([0.1, 0.2]), state, grid, chances)).toEqual({
      from: [0, 0, 0],
      to: [1, 0, 0],
      joint: undefined,
    });
    // Keep straight (0.2 < 1/2): no joint.
    expect(stepPipe(scripted([0.2]), state, grid, chances)).toEqual({
      from: [1, 0, 0],
      to: [2, 0, 0],
      joint: undefined,
    });
    // Turn to +y: a joint at the corner, a ball since ball chance is 1.
    expect(
      stepPipe(scripted([0.9, 0.4, 0.2, 0.5, 0.5]), state, grid, chances),
    ).toEqual({
      from: [2, 0, 0],
      to: [2, 1, 0],
      joint: "ball",
    });
    expect(state.cells).toEqual([
      [0, 0, 0],
      [1, 0, 0],
      [2, 0, 0],
      [2, 1, 0],
    ]);
    expect(state.previous).toEqual([2, 0, 0]);
    expect(grid.size).toBe(4);
  });

  it("stays put when the next cell is taken or outside the grid", () => {
    const grid = new PipeGrid();
    const state = createPipeState([GRID_HALF, 0, 0]);
    grid.take(state.current);
    expect(
      stepPipe(scripted([0.1, 0.2]), state, grid, chances),
    ).toBeUndefined();
    expect(state.current).toEqual([GRID_HALF, 0, 0]);
    grid.take([GRID_HALF - 1, 0, 0]);
    expect(
      stepPipe(scripted([0.1, 0.9]), state, grid, chances),
    ).toBeUndefined();
    expect(grid.size).toBe(2);
    expect(state.cells).toHaveLength(1);
  });

  it("never leaves the grid or crosses itself over a long random run", () => {
    const rng = seededRandom(42);
    const grid = new PipeGrid();
    const state = createPipeState(randomCell(rng));
    grid.take(state.current);
    const seen = new Set<string>([state.current.join(",")]);
    for (let frame = 0; frame < 5000; frame += 1) {
      const step = stepPipe(rng, state, grid, { teapot: 1 / 200, ball: 1 / 3 });
      if (!step) continue;
      expect(inBounds(step.to)).toBe(true);
      expect(seen.has(step.to.join(","))).toBe(false);
      seen.add(step.to.join(","));
    }
    expect(seen.size).toBeGreaterThan(50);
    expect(grid.size).toBe(seen.size);
  });
});
