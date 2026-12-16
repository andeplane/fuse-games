import assert from "node:assert/strict";
import { WINGS_DY, type PoseContext } from "../src/render/animation.js";
import { frameIndex } from "../src/render/manifest.js";
import { manifest, RULES } from "./render-kit.js";

export const art = manifest();
export const still: PoseContext = {
  rules: RULES,
  time: 0,
  dy: WINGS_DY,
  sinceFlap: Infinity,
  inGate: false,
};
export const frameOf = (sheet: string, name: string): number => {
  const def = art.assets[sheet];
  assert.ok(def, sheet);
  assert.ok(name in def.frames, `${sheet} has a frame ${name}`);
  return frameIndex(def, name);
};
