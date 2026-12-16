import type { MediaPlayerDeps } from "../mediaplayer/mediaPlayerDepsContext";
import { MediaPlayerDepsContext } from "../mediaplayer/mediaPlayerDepsContext";
import { SoundServiceContext } from "../sounds/soundContext";
import type { WinampDeps } from "../winamp/winampDepsContext";
import { WinampDepsContext } from "../winamp/winampDepsContext";
import { createWinampRegistry } from "../winamp/winampRegistry";
import { WinampRegistryContext } from "../winamp/winampRegistryContext";
import { FakeSoundService } from "./soundService";
import type { FakeWebampPlayer } from "./webampPlayer";
import { createFakeWebampPlayer } from "./webampPlayer";
import { provider } from "./testProvider";
import { TEST_BASE } from "./portalFixture";
/** The media player's scheduled ticks, fired by the test rather than a clock. */
export class MediaPlayerScheduler {
  private pending: (() => void)[] = [];

  schedule = (callback: () => void, _ms: number): (() => void) => {
    this.pending.push(callback);
    return () => {
      this.pending = this.pending.filter((entry) => entry !== callback);
    };
  };

  get size(): number {
    return this.pending.length;
  }

  /** Runs every pending callback once (each may schedule the next). */
  fire(): void {
    const batch = this.pending;
    this.pending = [];
    for (const callback of batch) callback();
  }
}

export function createTestMediaPlayerDeps(
  scheduler: MediaPlayerScheduler,
  overrides: Partial<MediaPlayerDeps> = {},
): MediaPlayerDeps {
  return { schedule: scheduler.schedule, ...overrides };
}

/** A Webamp player that never touches the DOM or audio; every player created is collected in `players`. */
export function createTestWinampDeps(
  players: FakeWebampPlayer[],
  overrides: Partial<WinampDeps> = {},
): WinampDeps {
  return {
    createPlayer: vi.fn(async () => {
      const player = createFakeWebampPlayer();
      players.push(player);
      return player;
    }),
    // Never fires spontaneously; a test simulating a playback failure overrides this and calls the callback itself.
    subscribeMediaErrors: vi.fn(() => () => undefined),
    base: TEST_BASE,
    ...overrides,
  };
}

export type MediaOptions = {
  /** Defaults to a fake Webamp player; pass `{ createPlayer: undefined }` for "not available in this preview". */
  winampDeps?: Partial<WinampDeps>;
  /** Defaults to a manual scheduler (`mediaPlayerTimers.fire()` advances the fake player one tick). */
  mediaPlayerDeps?: Partial<MediaPlayerDeps>;
  /** Defaults to a recording fake that reports every sound as audible. */
  sounds?: FakeSoundService;
};
export function createMediaFixture(options: MediaOptions) {
  const winampPlayers: FakeWebampPlayer[] = [];
  const winampDeps = createTestWinampDeps(winampPlayers, options.winampDeps);
  const winampRegistry = createWinampRegistry();
  const sounds = options.sounds ?? new FakeSoundService();
  const mediaPlayerTimers = new MediaPlayerScheduler();
  const mediaPlayerDeps = createTestMediaPlayerDeps(
    mediaPlayerTimers,
    options.mediaPlayerDeps,
  );
  return {
    winampPlayers,
    winampDeps,
    sounds,
    mediaPlayerTimers,
    mediaPlayerDeps,
    winampRegistry,
    winampDepsProviders: [
      provider(WinampDepsContext, winampDeps),
      provider(WinampRegistryContext, winampRegistry),
    ],
    mediaPlayerDepsProviders: [
      provider(MediaPlayerDepsContext, mediaPlayerDeps),
      provider(SoundServiceContext, sounds),
    ],
  };
}
