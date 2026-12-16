import { ACTIONS, type Prefs } from "../../src/app/prefs.js";

/** Every bound key, to check none is on two actions. */
export const allKeys = (prefs: Prefs) =>
  ACTIONS.flatMap((action) => prefs.keys[action]);
export const custom = (): Prefs => ({
  keys: {
    left: ["KeyQ", "Numpad4"],
    down: ["KeyW"],
    up: ["KeyE"],
    right: ["KeyR", "Semicolon"],
    item: [],
  },
  speed: 2.25,
  down: true,
  offsetMs: -35,
  visualMs: 20,
  audioMs: 140,
});
