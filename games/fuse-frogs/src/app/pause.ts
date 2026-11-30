/**
 * A clock that can be stopped: a solo run's pause (Fusemania's `createPauseClock`).
 *
 * A solo room has nobody to keep time with, so its room clock is this one. While it is stopped no tick comes due and
 * the run's clock stands still; started again it goes on from where it stood, so the room never sees a gap and the
 * time left is exactly what it was. The engine knows nothing of it: a pause is not an input and changes no rule.
 */
export interface PauseClock {
  /** The time source's time less every pause so far. */
  now(): number;
  readonly paused: boolean;
  pause(): void;
  resume(): void;
}

export function createPauseClock(source: () => number): PauseClock {
  /** Time spent paused before the pause that is running. */
  let lost = 0;
  /** When the running pause began, on the source's clock. */
  let since: number | undefined;
  return {
    now: () => (since ?? source()) - lost,
    get paused() {
      return since !== undefined;
    },
    pause() {
      since ??= source();
    },
    resume() {
      if (since === undefined) return;
      lost += source() - since;
      since = undefined;
    },
  };
}
