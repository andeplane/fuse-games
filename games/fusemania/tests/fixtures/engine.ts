import assert from "node:assert/strict";
import {
  RELEASE,
  SCORE_MODE,
  TICK_MS,
  createWorld,
  stepWorld,
  type Input,
  type World,
} from "../../src/engine/index.js";
import { testLibrary } from "./songs.js";

export const library = testLibrary();
export const EASY = 0,
  HARD = 1;

export function world(
  charts: readonly number[] = [EASY],
  mode = SCORE_MODE,
  bots: readonly boolean[] = [],
): World {
  const made = createWorld(
    library,
    "grid",
    mode,
    1234,
    charts.map((chart, index) => ({
      id: `p${index}`,
      bot: bots[index] === true,
      chart,
    })),
    1000,
  );
  assert.ok(made);
  return made;
}
/** Folds ticks until the song clock reaches `ms`, feeding each input on the first tick at or after its time. */
export function run(
  state: World,
  ms: number,
  inputs: readonly Input[] = [],
): void {
  const queue = [...inputs].sort((a, b) => a.ms - b.ms);
  while (state.ms < ms && state.phase !== "over") {
    const now = state.ms + TICK_MS;
    const due: Input[] = [];
    while (queue.length && queue[0]!.ms <= now) due.push(queue.shift()!);
    stepWorld(
      library,
      state,
      due.sort((a, b) => a.slot - b.slot),
    );
  }
}
export const tapAt = ({
  column,
  ms,
}: {
  column: number;
  ms: number;
}): Input[] => [
  { slot: 0, code: column, ms },
  { slot: 0, code: column + RELEASE, ms: ms + 60 },
];
