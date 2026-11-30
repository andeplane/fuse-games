import type { Store } from "fuse-ui/room-session";

/** Where this browser keeps its best solo run: swarms cleared before the clock ran out. */
export const BEST_KEY = "fuse-frogs:best";

/** The best solo run on this browser, or nothing when there is none (or what is stored is not a count). */
export function readBest(store: Store): number | undefined {
  const value = Number(store.getItem(BEST_KEY) ?? NaN);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

/**
 * Keeps the solo best. `settle` is called every frame a solo run is over, with its match and the swarms cleared: the
 * first call for a match reads the best there was and stores the new one if it is higher; every call answers with the
 * best as it stood before this run, so the results can say NEW BEST for as long as they are up (Elasto Fuse's pattern).
 */
export function createBest(store: Store): {
  settle(matchId: string, swarms: number): number | undefined;
} {
  let settled = "",
    before: number | undefined;
  return {
    settle(matchId, swarms) {
      if (matchId !== settled) {
        settled = matchId;
        before = readBest(store);
        if (swarms > 0 && (before === undefined || swarms > before))
          store.setItem(BEST_KEY, String(swarms));
      }
      return before;
    },
  };
}
