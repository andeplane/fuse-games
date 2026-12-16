import {
  responseLatencies,
  type SteeringInput,
  type ControlSample,
} from "./response-latency.js";

export interface Snapshot {
  kind: "snapshot";
  at: number;
  epochAt: number;
  matchId: string;
  round: number;
  tick: number;
  phase: string;
  playerId: string;
  players: Array<{
    id: string;
    alive: boolean;
    angle: number;
    heldMotion?: { left: boolean; right: boolean };
  }>;
  metrics: {
    rollbacks: number;
    rollbackTicks: number;
    rtt: Record<string, number>;
    sentBytes: number;
  };
}
interface Input extends SteeringInput {
  kind: "input";
  at: number;
  epochAt: number;
  left: boolean;
  right: boolean;
  tick: number;
}
interface Death {
  kind: "event";
  epochAt: number;
  playerId: string;
  matchId: string;
  round: number;
  tick: number;
}
interface Wire {
  sent: number;
  received: number;
}
export interface Trace {
  id: string;
  snapshots: Snapshot[];
  inputs: Input[];
  deaths: Death[];
  wire: Wire;
  renders: ControlSample[];
}
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!
    : null;
};
const stats = (values: number[]) => ({
  count: values.length,
  p50: percentile(values, 0.5),
  p95: percentile(values, 0.95),
});

function responsesFor(trace: Trace, traces: Trace[]) {
  const ownResponse = responseLatencies(
    trace.inputs,
    trace.snapshots,
    trace.snapshots,
    trace.id,
  );
  const remoteResponse = traces
    .filter((other) => other !== trace)
    .map((other) =>
      responseLatencies(
        trace.inputs,
        trace.snapshots,
        other.snapshots,
        trace.id,
      ),
    );
  const ownLatency = [...ownResponse.press, ...ownResponse.release];
  const remoteLatency = remoteResponse.flatMap((response) => [
    ...response.press,
    ...response.release,
  ]);
  return { ownResponse, remoteResponse, ownLatency, remoteLatency };
}

function summarizePeer(trace: Trace, traces: Trace[], elapsed: number) {
  const first = trace.snapshots.find((s) => s.phase === "playing"),
    last = trace.snapshots.at(-1)!;
  const minutes = Math.max(
    1e-6,
    (last.epochAt - (first?.epochAt ?? last.epochAt)) / 60_000,
  );
  const rollbacks = last.metrics.rollbacks - (first?.metrics.rollbacks ?? 0),
    rollbackTicks =
      last.metrics.rollbackTicks - (first?.metrics.rollbackTicks ?? 0);
  const { ownResponse, remoteResponse, ownLatency, remoteLatency } =
    responsesFor(trace, traces);

  return {
    id: trace.id,
    playingRider: trace.snapshots.some(
      (sample) =>
        sample.phase === "playing" &&
        sample.players.some((player) => player.id === trace.id && player.alive),
    ),
    ownInputs: ownResponse.eligible,
    payloadBytesPerSecond: {
      sent: Math.round(trace.wire.sent / elapsed),
      received: Math.round(trace.wire.received / elapsed),
    },
    rollbacksPerMinute: Number((rollbacks / minutes).toFixed(1)),
    ticksPerRollback: rollbacks
      ? Number((rollbackTicks / rollbacks).toFixed(1))
      : 0,
    inputToOwnStateMs: stats(ownLatency),
    inputToRemoteStateMs: stats(remoteLatency),
    pressToRemoteStateMs: stats(
      remoteResponse.flatMap((response) => response.press),
    ),
    releaseToRemoteStateMs: stats(
      remoteResponse.flatMap((response) => response.release),
    ),
    responses: {
      eligible:
        ownResponse.eligible +
        remoteResponse.reduce((sum, response) => sum + response.eligible, 0),
      timedOut:
        ownResponse.timedOut +
        remoteResponse.reduce((sum, response) => sum + response.timedOut, 0),
    },
    rtt: last.metrics.rtt,
  };
}

export function measurement(
  traces: Trace[],
  impaired: boolean,
  elapsed: number,
) {
  const perPeer = traces.map((trace) => summarizePeer(trace, traces, elapsed));
  // Crash to death shown: the earliest page to emit a death versus every other page emitting the same death.
  const deathDelays: number[] = [];
  const deaths = new Map<string, number[]>();
  for (const trace of traces)
    for (const death of trace.deaths) {
      const key = `${death.matchId}:${death.round}:${death.tick}:${death.playerId}`;
      deaths.set(key, [...(deaths.get(key) ?? []), death.epochAt]);
    }
  for (const times of deaths.values()) {
    const first = Math.min(...times);
    for (const time of times)
      if (time !== first) deathDelays.push(time - first);
  }
  return {
    impaired,
    seconds: elapsed,
    peers: perPeer,
    crashToDeathShownMs: stats(deathDelays),
    deathsObserved: deaths.size,
    rounds: Math.max(...traces.map((trace) => trace.snapshots.at(-1)!.round)),
  };
}
