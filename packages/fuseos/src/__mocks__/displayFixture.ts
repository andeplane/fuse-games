import type { GameLaunchKind, OsAnalytics } from "../analytics/osAnalytics";
import { OsAnalyticsContext } from "../analytics/osAnalytics";
import {
  DisplayPrefsStoreContext,
  MemoryDisplayPrefsStore,
} from "../desktop/displayPrefsStore";
import {
  MemoryWallpaperStore,
  WallpaperStoreContext,
} from "../desktop/wallpaperStore";
import type { DisplayEffectsDeps } from "../display/effects/effectsDeps";
import {
  createManualTimers as createManualEffectsTimers,
  DisplayEffectsDepsContext,
} from "../display/effects/effectsDeps";
import {
  DisplayEffectsStoreContext,
  MemoryDisplayEffectsStore,
} from "../display/effects/effectsStore";
import type { ScreenSaverDeps } from "../screensaver/screenSaverDepsContext";
import { ScreenSaverDepsContext } from "../screensaver/screenSaverDepsContext";
import {
  MemoryScreenSaverStore,
  ScreenSaverStoreContext,
} from "../screensaver/screenSaverStore";
import {
  FuseOsPrefsStoreContext,
  MemoryFuseOsPrefsStore,
} from "../settings/fuseosPrefsStore";
import type { LaunchDevice } from "../settings/launchDevice";
import { LaunchDeviceContext } from "../settings/launchDevice";
import { provider } from "./testProvider";
export const DESKTOP_DEVICE: LaunchDevice = {
  finePointer: true,
  viewportWidth: 1280,
};

export const PHONE_DEVICE: LaunchDevice = {
  finePointer: false,
  viewportWidth: 390,
};

export type LaunchRecord = { game: string; launch: GameLaunchKind };

/** An `OsAnalytics` that remembers every launch it was told about. */
export function createRecordingOsAnalytics(): OsAnalytics & {
  launches: LaunchRecord[];
} {
  const launches: LaunchRecord[] = [];
  return {
    launches,
    gameLaunched: (game, launch) => {
      launches.push({ game, launch });
    },
  };
}

/** Screen saver deps that never start the saver on their own: no idle timer fires and three.js is never loaded. */
export function createTestScreenSaverDeps(
  overrides: Partial<ScreenSaverDeps> = {},
): ScreenSaverDeps {
  return {
    setTimeout: () => globalThis.setTimeout(() => undefined, 0),
    clearTimeout: (handle) => globalThis.clearTimeout(handle),
    subscribeActivity: () => () => undefined,
    isVisible: () => true,
    isGameFocused: () => false,
    loadPipes: () => new Promise(() => undefined),
    ...overrides,
  };
}

export type DisplayOptions = {
  wallpaperStore?: MemoryWallpaperStore;
  displayPrefsStore?: MemoryDisplayPrefsStore;
  /** Display Properties' Appearance and Effects; defaults to everything off, Windows Standard. */
  effectsStore?: MemoryDisplayEffectsStore;
  /** Defaults to manual timers (`effectsTimers` in the result) and no curvature map. */
  effectsDeps?: Partial<DisplayEffectsDeps>;
  prefsStore?: MemoryFuseOsPrefsStore;
  /** Defaults to a wide, mouse-driven desktop, where games open in windows. */
  launchDevice?: LaunchDevice;
  /** Defaults to a fresh store: 3D Pipes after 5 idle minutes. */
  screenSaverStore?: MemoryScreenSaverStore;
  /** Defaults to timers that never fire and a pipes loader that never resolves (no three.js in tests). */
  screenSaverDeps?: Partial<ScreenSaverDeps>;
};
export function createDisplayFixture(options: DisplayOptions) {
  const wallpaperStore = options.wallpaperStore ?? new MemoryWallpaperStore();
  const displayPrefsStore =
    options.displayPrefsStore ?? new MemoryDisplayPrefsStore();
  const prefsStore = options.prefsStore ?? new MemoryFuseOsPrefsStore();
  const launchDevice = options.launchDevice ?? DESKTOP_DEVICE;
  const osAnalytics = createRecordingOsAnalytics();
  const effectsStore = options.effectsStore ?? new MemoryDisplayEffectsStore();
  const effectsTimers = createManualEffectsTimers();
  const effectsDeps: DisplayEffectsDeps = {
    setTimeout: effectsTimers.setTimeout,
    clearTimeout: effectsTimers.clearTimeout,
    createCurvatureMap: () => undefined,
    ...options.effectsDeps,
  };
  const screenSaverStore =
    options.screenSaverStore ?? new MemoryScreenSaverStore();
  const screenSaverDeps = createTestScreenSaverDeps(options.screenSaverDeps);
  return {
    wallpaperStore,
    displayPrefsStore,
    prefsStore,
    launchDevice,
    osAnalytics,
    effectsStore,
    effectsTimers,
    effectsDeps,
    screenSaverStore,
    screenSaverDeps,
    screenSaverStoreProviders: [
      provider(ScreenSaverStoreContext, screenSaverStore),
      provider(ScreenSaverDepsContext, screenSaverDeps),
    ],
    wallpaperStoreProviders: [
      provider(WallpaperStoreContext, wallpaperStore),
      provider(DisplayPrefsStoreContext, displayPrefsStore),
      provider(FuseOsPrefsStoreContext, prefsStore),
      provider(LaunchDeviceContext, () => launchDevice),
      provider(OsAnalyticsContext, osAnalytics),
      provider(DisplayEffectsStoreContext, effectsStore),
      provider(DisplayEffectsDepsContext, effectsDeps),
    ],
  };
}
