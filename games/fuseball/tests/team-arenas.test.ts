import test from "node:test";
import assert from "node:assert/strict";
import {
  CAPACITY,
  MAPS,
  MAP_IDS,
  TEAM_MAPS,
  TEAM_MAP_IDS,
  TEAM_MAX,
  createWorld,
  decodeWorld,
  encodeWorld,
  isMapId,
  isTeamMapId,
  levelFaults,
  mapOf,
  teamSizeOf,
} from "../src/engine/index.js";
import { SUB } from "../src/engine/math.js";
import { ids } from "./fixtures/teams.js";
/**
 * The team modes: 2v2 and 3v3 on the team arenas. What a duel already covers (the motion, the bubbles, the pace) is
 * covered where it always was; this file is what is new with more than one rider a side.
 */
test("the team arenas are bigger than a duel's, valid, mirrored and marked for three a side", () => {
  assert.ok(TEAM_MAP_IDS.length >= 3, "several team arenas");
  assert.equal(TEAM_MAX, 3);
  assert.equal(CAPACITY, 2 * TEAM_MAX);
  for (const id of TEAM_MAP_IDS) {
    const map = TEAM_MAPS[id];
    assert.equal(map.id, id);
    assert.equal(mapOf(id), map);
    assert.ok(isMapId(id) && isTeamMapId(id));
    assert.ok(map.w * map.h >= 2 * 640 * 360, `${id}: at least twice the room`);
    assert.equal(teamSizeOf(map), 3, `${id}: three marks a side`);
    assert.ok(map.solids.length >= 8, `${id}: walls and ledges`);
    assert.deepEqual(levelFaults(map), [], id);
    // The sides take turns down the marks, each facing its mirror image.
    map.spawns.forEach((spawn, place) => {
      const mirror = map.spawns[place ^ 1]!;
      assert.equal(spawn.x, map.w - mirror.x, `${id}: mark ${place}`);
      assert.equal(
        spawn.x < map.w / 2,
        place % 2 === 0,
        `${id}: mark ${place}`,
      );
    });
  }
  for (const id of MAP_IDS) {
    assert.ok(!isTeamMapId(id));
    assert.equal(teamSizeOf(MAPS[id]), 1);
    assert.deepEqual([MAPS[id].w, MAPS[id].h], [640, 360]);
  }
  assert.equal(
    new Set([...MAP_IDS, ...TEAM_MAP_IDS]).size,
    MAP_IDS.length + TEAM_MAP_IDS.length,
    "no id twice",
  );
});

test("a match seats two, four or six riders, the sides taking turns, each on a mark of its own", () => {
  for (const count of [2, 4, 6]) {
    const world = createWorld("mainframe", ids(count));
    assert.equal(world.riders.length, count);
    assert.equal(world.bubbles.length, count);
    world.riders.forEach((rider, index) => {
      const mark = TEAM_MAPS.mainframe.spawns[index]!;
      assert.deepEqual(
        [rider.index, rider.slot, rider.x, rider.y, rider.facing],
        [
          index,
          index % 2,
          mark.x * SUB,
          mark.y * SUB,
          index % 2 === 0 ? 1 : -1,
        ],
      );
    });
    assert.ok(decodeWorld(encodeWorld(world)));
  }
  assert.throws(() => createWorld("mainframe", ids(3)), /seat/);
  assert.throws(() => createWorld("mainframe", ids(8)), /seat/);
  assert.throws(() => createWorld("mainframe", ids(1)), /seat/);
  assert.throws(() => createWorld("gridlock", ids(4)), /seat/, "a duel arena");
});
