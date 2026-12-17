import test from "node:test";
import assert from "node:assert/strict";
import {
  QualityGovernor,
  qualityParam,
  softwareRenderer,
} from "../src/render3d/fx.js";

test("quality: ?quality forces a level, else it starts high and drops for good when frames run slow", () => {
  assert.equal(qualityParam("?quality=low"), "low");
  assert.equal(qualityParam("?mute&quality=high"), "high");
  assert.equal(qualityParam("?quality=ultra"), undefined);
  const forced = new QualityGovernor("high", 34, 10, 0);
  for (let i = 0; i < 50; i++) forced.sample(100);
  assert.equal(forced.level, "high");
  const fast = new QualityGovernor(undefined, 34, 10, 5);
  for (let i = 0; i < 50; i++) fast.sample(16);
  // A hidden tab's long gap, back to fast frames after it, is not slowness.
  for (let i = 0; i < 50; i++) fast.sample(i % 2 ? 1000 : 16);
  assert.equal(fast.level, "high");
  const slow = new QualityGovernor(undefined, 34, 10, 5);
  const changes = Array.from({ length: 30 }, () => slow.sample(50)).filter(
    Boolean,
  ).length;
  assert.deepEqual([slow.level, changes], ["low", 1]);
  for (let i = 0; i < 50; i++) slow.sample(5);
  assert.equal(slow.level, "low", "no flip-flopping back");
});

test("quality: a device at a frame a second drops within seconds; a software renderer starts low", () => {
  // Defaults: 90-frame window, 30-frame warm-up. Every frame of a run of second-long frames counts (as 250 ms).
  const crawl = new QualityGovernor();
  const frames = Array.from({ length: 60 }, () => crawl.sample(1000)).indexOf(true) + 1; // prettier-ignore
  assert.equal(crawl.level, "low");
  assert.ok(frames > 0 && frames <= 30, `dropped after ${frames} frames`);
  assert.equal(new QualityGovernor(undefined, 34, 90, 30, "low").level, "low");
  assert.equal(new QualityGovernor("high", 34, 90, 30, "low").level, "high");
  for (const name of [
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)",
    "llvmpipe (LLVM 15.0.7, 256 bits)",
  ])
    // prettier-ignore
    assert.ok(softwareRenderer(name), name);
  for (const name of [
    "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)",
    "Apple M2",
    "Adreno (TM) 730",
    "",
  ])
    // prettier-ignore
    assert.ok(!softwareRenderer(name), name);
});

test("quality changes only once the frame window exceeds the budget", () => {
  const governor = new QualityGovernor(undefined, 20, 3, 0);
  // The first window exactly meets its budget.
  for (const ms of [10, 20, 30]) assert.equal(governor.sample(ms), false);
  assert.equal(governor.level, "high");
  assert.equal(governor.sample(31), false);
  assert.equal(governor.sample(30), true);
  assert.equal(governor.level, "low");
});
