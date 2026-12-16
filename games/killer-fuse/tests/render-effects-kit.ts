import { type Plan } from "../src/render/effect-plan.js";

export const sounds = (plan: Plan): string[] =>
  plan.sounds.map((cue) => cue.name);
