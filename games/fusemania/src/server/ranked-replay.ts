import { RoomError } from "fuse-network-be";
import { record } from "fuse-telemetry/metrics-database";
import {
  createWorld,
  stepWorld,
  rating,
  SCORE_MODE,
  TICK_MS,
  type Library,
} from "../engine/index.js";
import { MAX_RUN_INPUTS, type SongInput } from "../song-scores.js";

export interface RunChart {
  song: string;
  chart: number;
  leadIn: number;
}

const integer = (n: unknown): n is number => Number.isSafeInteger(n);

function readInput(value: unknown): SongInput {
  const input = record(value);
  if (
    !input ||
    Object.keys(input).length !== 3 ||
    !integer(input.at) ||
    !integer(input.code) ||
    !integer(input.ms) ||
    input.code < 0 ||
    input.code > 7
  )
    throw new RoomError(400, "Invalid input log");
  return { at: input.at, code: input.code, ms: input.ms };
}

function readInputs(raw: unknown, ticket: RunChart, endMs: number) {
  const data = record(raw);
  if (!Array.isArray(data?.inputs) || data.inputs.length > MAX_RUN_INPUTS)
    throw new RoomError(400, "Invalid input log");
  const inputs: SongInput[] = [];
  let last = -ticket.leadIn;
  for (const value of data.inputs) {
    const input = readInput(value);
    if (
      input.at < last ||
      input.at <= -ticket.leadIn ||
      input.at > endMs + TICK_MS ||
      (input.at + ticket.leadIn) % TICK_MS !== 0 ||
      Math.abs(input.ms - input.at) > 300
    )
      throw new RoomError(400, "Invalid input log");
    inputs.push(input);
    last = input.at;
  }
  return { inputs, reported: data.rating };
}

function replay(
  library: Library,
  ticket: RunChart,
  endMs: number,
  inputs: SongInput[],
) {
  const world = createWorld(
    library,
    ticket.song,
    SCORE_MODE,
    0,
    [{ id: "ranked", chart: ticket.chart, bot: false }],
    ticket.leadIn,
  )!;
  let at = 0;
  const maxTicks = Math.ceil((endMs + ticket.leadIn) / TICK_MS);
  for (let ticks = 0; ticks < maxTicks && world.phase !== "over"; ticks++) {
    const tick: { slot: number; code: number; ms: number }[] = [];
    while (inputs[at]?.at === world.ms + TICK_MS) {
      const input = inputs[at++]!;
      tick.push({ slot: 0, code: input.code, ms: input.ms });
    }
    stepWorld(library, world, tick);
  }
  if (world.phase !== "over") throw new Error("Ranked replay did not finish");
  if (at !== inputs.length)
    throw new RoomError(400, "Inputs after the song ended");
  return rating(
    library.steps(ticket.song, ticket.chart)!,
    world.players[0]!.score,
  );
}

/** Reconstruct one ranked song from the recorded taps before accepting its score. */
export function verifyRun(
  library: Library,
  ticket: RunChart,
  endMs: number,
  raw: unknown,
) {
  const { inputs, reported } = readInputs(raw, ticket, endMs);
  const result = replay(library, ticket, endMs, inputs);
  if (reported !== result)
    throw new RoomError(400, "The replay did not match the reported result");
  if (result < 0 || result > 1_000_000)
    throw new RoomError(400, "Invalid ranked result");
  return { inputs, result };
}
