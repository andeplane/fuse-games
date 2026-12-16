import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  renameSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import {
  aiCommands,
  AI_STRATEGIES,
  type AiStrategy,
} from "../games/fuse-craft/src/engine/ai.js";
import { CONSTRUCTIONS } from "../games/fuse-craft/src/engine/catalog.js";
import {
  createMatch,
  loadMap,
  step,
  hashState,
  encodeState,
  type Command,
  type World,
  type MapDefinition,
} from "../games/fuse-craft/src/engine/index.js";
import { verifyCraftReplay } from "./lib/fuse-craft-replay.js";

// Every match uses production rules and ordinary commands. No instant build,
// injected resources or artificial "winner" when the time budget expires.
// Bump when match setup, command generation, stepping or result measurement
// changes. Existing manifests without this field used this same version-1 loop.
const harnessVersion = 3;
const option = (name: string, fallback: string) => {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : (process.argv[index + 1] ?? fallback);
};
const output = resolve(option("out", "/tmp/fuse-craft-tournament"));
mkdirSync(output, { recursive: true });
const maps: MapDefinition[] = [
  "skirmish-24",
  "open-front",
  "narrow-front",
  "lean-resources",
  "close-quarters",
  "twin-hemispheres",
  "synapse-islands",
  "cortex-crossing",
  "grand-cortex",
].map((id) =>
  loadMap(
    JSON.parse(
      readFileSync(
        new URL(`../games/fuse-craft/maps/${id}.json`, import.meta.url),
        "utf8",
      ),
    ),
  ),
);
const mapOption = option("maps", "all");
const selectedMaps = mapOption.split(",");
if (
  selectedMaps[0] !== "all" &&
  selectedMaps.some((id) => !maps.some((map) => map.id === id))
)
  throw new Error("Unknown map");
const names = option("strategies", AI_STRATEGIES.join(",")).split(",");
if (!names.every((name) => AI_STRATEGIES.includes(name as AiStrategy)))
  throw new Error("Unknown strategy");
if (new Set(names).size !== names.length) throw new Error("Duplicate strategy");
const strategies = names as AiStrategy[];
// Only a standalone "all" expands the catalog. Earlier runs could use it as a list prefix.
const activeMaps = maps.filter(
  (map) => mapOption === "all" || selectedMaps.includes(map.id),
);
const recordAll = option("replay", "sample") === "all";
const plan = planMatches(activeMaps, strategies);

const seconds = Number(option("seconds", "900"));
// Powerups vary per match through the match id; without the flag runs are
// identical to earlier matrices.
const powerups = process.argv.includes("--powerups");
if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600)
  throw new Error("seconds must be 1..3600");
const source = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const dirty = execFileSync("git", ["diff", "--stat"], {
  encoding: "utf8",
}).trim();
const rows: object[] = [];
const completed = new Set<string>();
const manifestPath = `${output}/manifest.json`;
const resultsPath = `${output}/results.jsonl`;
interface PlannedMatch {
  map: MapDefinition;
  pair: readonly [AiStrategy, AiStrategy];
  slot: number;
  key: string;
  sampleReplay: boolean;
}

/** Match output order is map catalog order, then strategy pair, then seat assignment. */
function planMatches(
  maps: readonly MapDefinition[],
  strategies: readonly AiStrategy[],
) {
  const plan: PlannedMatch[] = [];
  const last = strategies.at(-1);
  for (const map of maps)
    for (const [index, alpha] of strategies.entries())
      for (const beta of strategies.slice(index))
        for (const slot of [0, 1])
          plan.push({
            map,
            pair: [alpha, beta],
            slot,
            key: `${map.id}-${alpha}-${beta}-${slot}`,
            sampleReplay: index === 0 && beta === last && slot === 0,
          });
  return plan;
}

const resume = process.argv.includes("--resume");
const simulationPaths = [
  "games/fuse-craft/src/engine",
  "games/fuse-craft/maps",
];
// Untracked engine or map files change the simulation as much as edits do.
const simulationDirty = [
  execFileSync("git", ["diff", "HEAD", "--stat", "--", ...simulationPaths], {
    encoding: "utf8",
  }),
  execFileSync(
    "git",
    ["ls-files", "--others", "--exclude-standard", "--", ...simulationPaths],
    { encoding: "utf8" },
  ),
]
  .join("")
  .trim();
const run = {
  harnessVersion,
  source,
  dirty,
  simulationDirty,
  command: process.argv,
  seconds,
  strategies,
  maps,
  ...(powerups ? { powerups } : {}),
};
if (resume) {
  const previous = JSON.parse(readFileSync(manifestPath, "utf8"));
  const previousMapIndex = previous.command.indexOf("--maps");
  const previousMaps =
    previousMapIndex < 0 ? "all" : previous.command[previousMapIndex + 1];
  if (
    (previous.harnessVersion ?? 1) !== harnessVersion ||
    (previous.simulationDirty ?? previous.dirty) ||
    previous.seconds !== seconds ||
    Boolean(previous.powerups) !== powerups ||
    JSON.stringify(previous.strategies) !== JSON.stringify(strategies) ||
    JSON.stringify(previous.maps) !== JSON.stringify(maps) ||
    previousMaps !== mapOption
  )
    throw new Error(
      "Cannot resume: original run is dirty or configuration differs",
    );
  // Presentation/docs commits do not invalidate a simulation run. Compare the
  // original engine and map source to the actual working tree, including edits.
  const changed = execFileSync(
    "git",
    [
      "diff",
      previous.source,
      "--",
      "games/fuse-craft/src/engine",
      "games/fuse-craft/maps",
    ],
    { encoding: "utf8" },
  );
  if (changed) throw new Error("Cannot resume: simulation source differs");
  const expected = new Set(plan.map(({ key }) => key));
  if (existsSync(resultsPath)) {
    for (const line of readFileSync(resultsPath, "utf8")
      .split("\n")
      .filter(Boolean)) {
      const row = JSON.parse(line);
      if (
        !expected.has(row.key) ||
        completed.has(row.key) ||
        !row.hash ||
        !row.players ||
        ![
          previous.source,
          ...(previous.resumptions ?? []).map(
            (r: { source: string }) => r.source,
          ),
        ].includes(row.source)
      )
        throw new Error("Cannot resume: invalid or duplicate result");
      completed.add(row.key);
      rows.push(row);
    }
  }
  writeFileSync(
    `${manifestPath}.tmp`,
    JSON.stringify(
      { ...previous, resumptions: [...(previous.resumptions ?? []), run] },
      null,
      2,
    ),
  );
  renameSync(`${manifestPath}.tmp`, manifestPath);
  console.log(`Resuming ${completed.size} completed matches`);
} else {
  if (existsSync(manifestPath) || existsSync(resultsPath))
    throw new Error("Output already exists; use --resume or a new directory");
  writeFileSync(manifestPath, JSON.stringify(run, null, 2));
}

const TICKS_PER_SECOND = 20;
function playerMetrics(initialWorld: World) {
  return initialWorld.players.map(() => ({
    samples: 0,
    emptyFront: 0,
    disconnected: 0,
    idleBuilder: 0,
    unfinishedPaidJobsRemoved: 0,
    biomassOnRemovedJobs: 0,
    paidCancellations: 0,
    shieldAbsorbed: 0,
  }));
}
type Samples = ReturnType<typeof playerMetrics>;
function paidJobs(
  sampled: Samples,
  {
    prior,
    world,
    inputs,
  }: { prior: World; world: World; inputs: readonly Command[] },
) {
  prior.players.forEach((p, i) => {
    for (const job of p.queue.filter((j) => j.paid)) {
      if (
        world.players[i]!.queue.some((j) => j.cell === job.cell) ||
        // An upgrade leaves its neuron behind when cancelled, so only
        // a structure of the job's own kind means it finished.
        world.structures.some(
          (s) =>
            s.ownerId === p.id && s.cell === job.cell && s.kind === job.kind,
        )
      )
        continue;
      const metric = sampled[i]!;
      if (
        inputs.some(
          (c) =>
            c.playerId === p.id &&
            c.action.type === "cancelConstruction" &&
            c.action.cell === job.cell,
        )
      )
        metric.paidCancellations++;
      else {
        // This diagnostic includes upgrade-source loss and elimination
        // cleanup. Actual combat site losses are engine statistics.
        metric.unfinishedPaidJobsRemoved++;
        metric.biomassOnRemovedJobs += CONSTRUCTIONS[job.kind].cost;
      }
    }
  });
}
function samplePlayers(sampled: Samples, world: World) {
  world.players.forEach((p, i) => {
    const metric = sampled[i]!;
    metric.samples++;
    metric.idleBuilder += Number(p.worker.mode === "idle");
    metric.disconnected += world.structures.filter(
      (s) => s.ownerId === p.id && !s.connected,
    ).length;
    metric.emptyFront += Object.keys(p.priorities).filter(
      (cell) =>
        !world.particles.some(
          (q) =>
            q.ownerId === p.id &&
            q.mode === "stationed" &&
            q.cell === Number(cell),
        ),
    ).length;
  });
}
function recordMatch(initialWorld: World) {
  const claims: Record<string, number> = { alpha: 0, beta: 0 };
  let contact: number | null = null,
    rejected = 0;
  const sampled = playerMetrics(initialWorld);
  const builds: Record<string, Record<string, number>> = {
    alpha: {},
    beta: {},
  };

  function countEvents(world: World) {
    for (const event of world.outcomes) {
      if (event.type === "damage") contact ??= world.tick;
      if (event.type === "rejected") rejected++;
      if (event.type === "shielded") {
        const index = world.players.findIndex((p) => p.id === event.playerId);
        sampled[index]!.shieldAbsorbed += event.amount ?? 0;
      }
      if (event.type === "constructed") {
        const kind = world.structures.find((s) => s.cell === event.cell)?.kind;
        if (kind)
          builds[event.playerId]![kind] =
            (builds[event.playerId]![kind] ?? 0) + 1;
      }
    }
  }
  function observe(prior: World, world: World, inputs: readonly Command[]) {
    for (const o of world.outcomes)
      if (o.type === "claimed") claims[o.playerId]!++;

    paidJobs(sampled, { prior, world, inputs });
    countEvents(world);
    if (world.tick % TICKS_PER_SECOND === 0) samplePlayers(sampled, world);
  }
  return {
    observe,
    summary: () => ({ contact, rejected, sampled, builds, claims }),
  };
}

function playMatch({ map, pair, slot, key, sampleReplay }: PlannedMatch) {
  let world = createMatch(
    map,
    powerups ? { powerups: true, matchId: key } : {},
    [
      { id: "alpha", slot },
      { id: "beta", slot: 1 - slot },
    ],
  );
  const initial = encodeState(world);
  const commands: { tick: number; commands: Command[] }[] = [];

  const recorder = recordMatch(world);
  while (!world.finished && world.tick < seconds * TICKS_PER_SECOND) {
    const inputs = [
      ...aiCommands(world, "alpha", pair[0]),
      ...aiCommands(world, "beta", pair[1]),
    ];
    if (inputs.length) commands.push({ tick: world.tick, commands: inputs });
    const prior = world;
    world = step(world, inputs);

    recorder.observe(prior, world, inputs);
  }
  const { contact, rejected, sampled, builds, claims } = recorder.summary();
  const hash = hashState(world);
  // Replay logged public commands from a validated checkpoint, independent of AI.
  if (recordAll || sampleReplay) {
    const recording = {
      initial: JSON.parse(initial),
      commands,
      ticks: world.tick,
      hash,
    };
    verifyCraftReplay(recording, undefined, `Replay diverged: ${key}`);
    writeFileSync(`${output}/${key}.replay.json`, JSON.stringify(recording));
  }
  return {
    key,
    source,
    rules: world.rulesVersion,
    strategies: pair,
    slot,
    seconds: world.tick / TICKS_PER_SECOND,
    contact: contact === null ? null : contact / TICKS_PER_SECOND,
    result: world.finished ? (world.winnerId ?? "draw") : "timeout",
    victory: world.victory,
    rejected,
    hash,
    ...(powerups ? { claims } : {}),
    players: world.players.map((p, i) => ({
      id: p.id,
      strategy: pair[i],
      ...p.statistics,
      biomass: p.biomass,
      insight: p.insight,
      territory: p.territory,
      peakTerritory: Math.max(
        0,
        ...world.timeline.map(
          (sample) => sample.players.find((q) => q.id === p.id)!.territory,
        ),
      ),
      research: p.research,
      builds: builds[p.id],
      ...sampled[i],
    })),
  };
}

for (const match of plan) {
  if (completed.has(match.key)) continue;
  const row = playMatch(match);
  rows.push(row);
  writeFileSync(
    `${output}/results.jsonl.tmp`,
    rows.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
  renameSync(`${output}/results.jsonl.tmp`, resultsPath);
  console.log(JSON.stringify(row));
}
