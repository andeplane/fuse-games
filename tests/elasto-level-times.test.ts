import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { RuntimeDependencies } from "fuse-netcode";
import { MemoryTelemetryDatabase } from "fuse-telemetry/metrics-memory";
import { createDevRoomService } from "fuse-network-be";
import {
  LEVELS,
  RULES,
  STEPS_PER_SECOND,
} from "../games/elasto-fuse/src/engine/index.js";
import { rideBits } from "../games/elasto-fuse/src/app/rides.js";
import { verifiedTime } from "../games/elasto-fuse/src/level-times.js";
import { DEFAULT_SETTINGS } from "../games/elasto-fuse/src/online/game.js";
import { ElastoFuseRuntime } from "../games/elasto-fuse/src/online/runtime.js";
import { elastoLevelTimesHttp } from "../service/elasto-level-times.js";

async function openTimes(
  database: MemoryTelemetryDatabase,
  now: () => number,
  key: string | undefined,
  profileName?: string,
) {
  const service = createDevRoomService({
    gameIds: ["elasto-fuse"],
    httpExtension: () =>
      elastoLevelTimesHttp(
        database,
        {
          accounts: async () =>
            profileName
              ? new Map([
                  ["private-id", { username: profileName, updatedAt: 0 }],
                ])
              : new Map(),
        },
        async (token) => (token === "signed-in" ? "private-id" : undefined),
        key,
        now,
      ),
  });
  await new Promise<void>((resolve) =>
    service.server.listen(0, "127.0.0.1", resolve),
  );
  const port = (service.server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/api/games/elasto-fuse/level-times`,
    close: () => service.close(),
  };
}

test("the overview expires at five minutes while individual levels stay current", async () => {
  const database = new MemoryTelemetryDatabase();
  let now = 500;
  const app = await openTimes(database, () => now, "x".repeat(32));
  try {
    const overview = async () => {
      const res = await fetch(app.url + "?from=0");
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("cache-control"), "no-store");
      return (await res.json()).standings;
    };
    assert.deepEqual(await overview(), []);
    await database.transact(async (tx) => {
      tx.set(`telemetry-level-times/${RULES}-0`, {
        players: [{ uid: "private-id", name: "Ada", steps: 2, endedAt: now }],
      });
    });
    now += 299_999;
    assert.deepEqual(await overview(), []);
    const direct = await fetch(app.url + "?level=0");
    assert.deepEqual(await direct.json(), {
      players: [{ name: "Ada", steps: 2 }],
    });
    now++;
    assert.deepEqual(await overview(), [{ name: "Ada", records: 1 }]);
  } finally {
    await app.close();
  }
});

test("time requests reject unavailable service and ambiguous overview queries", async () => {
  const database = new MemoryTelemetryDatabase();
  const unavailable = await openTimes(database, () => 100, undefined);
  try {
    assert.equal((await fetch(unavailable.url + "?level=0")).status, 503);
  } finally {
    await unavailable.close();
  }
  const app = await openTimes(database, () => 100, "x".repeat(32));
  try {
    for (const query of ["", "?from=0&level=0", "?level=1.2", "?from=bad"]) {
      assert.equal((await fetch(app.url + query)).status, 400);
    }
    assert.equal(
      (await fetch(app.url + "?level=1", { method: "PUT" })).status,
      405,
    );
  } finally {
    await app.close();
  }
});

test("invalid submissions and a verified time without a profile name leave the level unchanged", async () => {
  const { run } = finishSolo();
  const database = new MemoryTelemetryDatabase();
  const app = await openTimes(database, () => 100, "x".repeat(32));
  const url = app.url + "?level=" + run.level;
  const post = (body: string, type = "application/json") =>
    fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer signed-in", "Content-Type": type },
      body,
    });
  try {
    assert.equal((await post("{}", "text/plain")).status, 415);
    assert.equal((await post("{")).status, 400);
    assert.equal((await post(" ".repeat(400_001))).status, 413);
    assert.equal((await post(JSON.stringify(run))).status, 409);
    assert.deepEqual(await (await fetch(url)).json(), { players: [] });
  } finally {
    await app.close();
  }
});

test("a full board resolves a finish at the cutoff by time and then account ID", async () => {
  const { run, time } = finishSolo();
  assert.ok(time !== undefined && time > 1);
  const database = new MemoryTelemetryDatabase();
  const app = await openTimes(database, () => 500, "x".repeat(32), "Ada");
  const url = app.url + "?level=" + run.level;
  const leaders = Array.from({ length: 99 }, (_, i) => ({
    uid: String(i),
    name: "Rider" + i,
    steps: 1,
    endedAt: i,
  }));
  try {
    for (const [uid, endedAt, ranked] of [
      ["zed", 499, false],
      ["ben", 500, false],
      ["zed", 500, true],
    ] as const) {
      await database.transact(async (tx) => {
        tx.set(`telemetry-level-times/${RULES}-${run.level}`, {
          players: [...leaders, { uid, endedAt, name: "Other", steps: time }],
        });
      });
      const saved = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: "Bearer signed-in",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(run),
      });
      assert.equal(saved.status, 200);
      assert.deepEqual(await saved.json(), { steps: time, ranked });
      const { players } = await (await fetch(url)).json();
      assert.equal(players.length, 100);
      assert.deepEqual(players.at(-1), {
        name: ranked ? "Ada" : "Other",
        steps: time,
      });
    }
  } finally {
    await app.close();
  }
});

/** Drive the normal solo runtime from the controls of a known finishing ride. */
function finishSolo() {
  const id = "00000lk";
  const level = LEVELS.findIndex((level) => level.id === id);
  const inputs = rideBits(id);
  let now = 0;
  const dependencies: RuntimeDependencies = {
    now: () => now,
    hidden: () => false,
    token: () => "match",
    generation: () => 1,
    schedule: () => () => {},
    onVisibilityChange: () => () => {},
  };
  const runtime = new ElastoFuseRuntime(
    "SOLO",
    { ...DEFAULT_SETTINGS, level },
    { state: () => {}, event: () => {}, status: () => {}, ready: () => {} },
    { humanName: "Ada", humanAvatar: "fox", dependencies },
  );
  runtime.start();
  assert.equal(runtime.finishedRun()?.run, undefined);
  const stepMs = 1000 / STEPS_PER_SECOND;
  for (let step = 0; step < inputs.length + 300; step++) {
    now = step * stepMs + 0.1;
    const ride = runtime.localRide();
    const at = Math.floor(ride?.step ?? -1);
    if (at >= 0) runtime.input(inputs[at] ?? 0);
    runtime.tickLoop();
    const run = runtime.finishedRun()?.run;
    if (run) {
      const time = runtime.roomState()?.world?.riders[0]?.run;
      assert.equal(
        verifiedTime(run),
        time,
        "proof replays the time the player saw",
      );
      runtime.stop();
      return { run, time };
    }
  }
  runtime.stop();
  assert.fail("the fixture did not finish through the solo runtime");
}

test("a signed-in solo finish ranks by replay time, and malformed or unsigned submissions leave the board alone", async () => {
  const { run, time } = finishSolo();
  const database = new MemoryTelemetryDatabase();
  const service = createDevRoomService({
    gameIds: ["elasto-fuse"],
    httpExtension: () =>
      elastoLevelTimesHttp(
        database,
        {
          accounts: async (uids) =>
            new Map(
              uids.map((uid) => [uid, { username: "Ada", updatedAt: 0 }]),
            ),
        },
        async (token) => (token === "signed-in" ? "private-id" : undefined),
        "a".repeat(32),
        () => 500,
      ),
  });
  await new Promise<void>((resolve) =>
    service.server.listen(0, "127.0.0.1", resolve),
  );
  const port = (service.server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}/api/games/elasto-fuse/level-times?level=${run.level}`;
  const post = (body: unknown, token?: string) =>
    fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  try {
    assert.deepEqual(await (await fetch(url)).json(), { players: [] });
    assert.equal((await post(run)).status, 401);
    for (const invalid of [
      { ...run, rules: "old" },
      { ...run, level: 0 },
      { ...run, steps: run.steps - 1 },
      { ...run, steps: run.steps + 1 },
      { ...run, inputs: [[0, 64]] },
      {
        ...run,
        inputs: [
          [1, 0],
          [1, 1],
        ],
      },
      { ...run, steps: Number.MAX_SAFE_INTEGER },
    ]) {
      assert.equal((await post(invalid, "signed-in")).status, 400);
    }
    const save = await post({ ...run, time: 1, name: "client" }, "signed-in");
    assert.equal(save.status, 200);
    assert.deepEqual(await save.json(), { steps: time, ranked: true });
    const duplicate = await post(run, "signed-in");
    assert.equal(duplicate.status, 200);
    assert.deepEqual(await (await fetch(url)).json(), {
      players: [{ name: "Ada", steps: time }],
    });
    const lastLevel = LEVELS.length - 1;
    await database.transact(async (tx) => {
      tx.set(`telemetry-level-times/${RULES}-${lastLevel}`, {
        players: [
          { uid: "private-id", name: "Ada Rocket", steps: 1, endedAt: 501 },
          { uid: "other", name: "Other", steps: 2, endedAt: 500 },
          { uid: "third", name: "Third", steps: 3, endedAt: 500 },
          { uid: "fourth", name: "Fourth", steps: 4, endedAt: 500 },
        ],
      });
      tx.set(`telemetry-level-times/${RULES}-0`, {
        players: [{ uid: "other", name: "Other", steps: 1, endedAt: 500 }],
      });
    });
    const overview = new URL(url);
    overview.search = "?from=0";
    const first = await (await fetch(overview)).json();
    assert.equal(first.levels.length, 50);
    assert.deepEqual(first.levels[0], [{ name: "Other", steps: 1 }]);
    assert.deepEqual(first.standings, [
      { name: "Ada Rocket", records: 2 },
      { name: "Other", records: 1 },
    ]);
    overview.search = `?from=${lastLevel}`;
    assert.deepEqual(await (await fetch(overview)).json(), {
      levels: [
        [
          { name: "Ada Rocket", steps: 1 },
          { name: "Other", steps: 2 },
          { name: "Third", steps: 3 },
        ],
      ],
    });
    overview.search = `?from=${LEVELS.length}`;
    assert.equal((await fetch(overview)).status, 400);
  } finally {
    await service.close();
  }
});
