import type { RenderOptions } from "@testing-library/react";
import { render } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { Shell } from "../Shell";
import { composeProviders, type ProviderEntry } from "./testProvider";
import { type DesktopOptions, createDesktopFixture } from "./desktopFixture";
import { type GameOptions, createGameFixture } from "./portalFixture";
import { type DisplayOptions, createDisplayFixture } from "./displayFixture";
import { type PaintOptions, createPaintFixture } from "./paintFixture";
import {
  type AssistantOptions,
  createAssistantFixture,
} from "./assistantFixture";
import { type MediaOptions, createMediaFixture } from "./mediaFixture";
import { type DiskOptions, createDiskFixture } from "./diskFixture";
import { type NetworkOptions, createNetworkFixture } from "./networkFixture";
export {
  immediateAppStateDeps,
  testWindowsDeps,
  createTestDesktopDeps,
  createTestMediaDeps,
} from "./desktopFixture";
export {
  FIXTURE_GAMES,
  TEST_BASE,
  createTestGames,
  createTestGamesDeps,
  createTestLauncherDeps,
} from "./portalFixture";
export {
  DESKTOP_DEVICE,
  PHONE_DEVICE,
  type LaunchRecord,
  createRecordingOsAnalytics,
  createTestScreenSaverDeps,
} from "./displayFixture";
export { createTestPaintDeps } from "./paintFixture";
export { TEST_SYSTEM_PROBE } from "./assistantFixture";
export {
  MediaPlayerScheduler,
  createTestMediaPlayerDeps,
  createTestWinampDeps,
} from "./mediaFixture";
export {
  type ManualTimers,
  createManualTimers,
  createTestFriendsDeps,
  createTestNetworkDeps,
} from "./networkFixture";
export type ProviderOptions = DesktopOptions &
  GameOptions &
  DisplayOptions &
  PaintOptions &
  AssistantOptions &
  MediaOptions &
  DiskOptions &
  NetworkOptions;
export function createWrapper(options: ProviderOptions = {}) {
  const desktop = createDesktopFixture(options);
  const portal = createGameFixture(options);
  const display = createDisplayFixture(options);
  const paint = createPaintFixture(options);
  const assistant = createAssistantFixture(options);
  const media = createMediaFixture(options);
  const disk = createDiskFixture(options);
  const network = createNetworkFixture(options);
  const { store, desktopDeps, mediaDeps } = desktop;
  const { launcherDeps, games, gamesDeps, hallOfFameDeps } = portal;
  const {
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
  } = display;
  const { surfaces, paintDeps, paintPrefs, paintRegistry } = paint;
  const { assistantDeps, assistantOptions, llmFactory, modelCache } = assistant;
  const {
    winampPlayers,
    winampDeps,
    sounds,
    mediaPlayerTimers,
    mediaPlayerDeps,
    winampRegistry,
  } = media;
  const { diskDeps, editors, recycleBinStore } = disk;
  const {
    dialUpSession,
    dialUpDeps,
    recentRooms,
    roomDirectory,
    networkDeps,
    friendTimers,
    friendsDeps,
    presence,
  } = network;
  /** Outermost first; each entry wraps everything after it. */
  const providers: readonly ProviderEntry[] = [
    ...assistant.system32DepsProviders,
    ...display.screenSaverStoreProviders,
    ...portal.fuseGamesProviders,
    ...network.presenceServiceProviders,
    ...desktop.appStateDepsProviders,
    ...portal.gamesDepsProviders,
    ...display.wallpaperStoreProviders,
    ...paint.paintDepsProviders,
    ...media.winampDepsProviders,
    ...assistant.assistantDepsProviders,
    ...disk.diskDepsProviders,
    ...portal.launcherDepsProviders,
    ...disk.recycleBinStoreProviders,
    ...media.mediaPlayerDepsProviders,
    ...network.dialUpSessionProviders,
    ...portal.hallOfFameDepsProviders,
  ];

  function Wrapper({ children }: { children: ReactNode }) {
    return composeProviders(
      providers,
      <Shell store={store} initialOpen={options.initialOpen}>
        {children}
      </Shell>,
    );
  }
  return {
    Wrapper,
    screenSaverStore,
    screenSaverDeps,
    recentRooms,
    roomDirectory,
    networkDeps,
    store,
    games,
    presence,
    friendsDeps,
    timers: friendTimers,
    desktopDeps,
    mediaDeps,
    gamesDeps,
    wallpaperStore,
    displayPrefsStore,
    effectsStore,
    effectsTimers,
    effectsDeps,
    prefsStore,
    launchDevice,
    osAnalytics,
    paintDeps,
    paintPrefs,
    paintRegistry,
    surfaces,
    assistantDeps,
    assistantOptions,
    winampDeps,
    winampPlayers,
    winampRegistry,
    llmFactory,
    modelCache,
    diskDeps,
    editors,
    launcherDeps,
    recycleBinStore,
    mediaPlayerDeps,
    mediaPlayerTimers,
    sounds,
    dialUpSession,
    dialUpDeps,
    hallOfFameDeps,
  };
}

export function renderWithProviders(
  ui: ReactElement,
  options: ProviderOptions = {},
  renderOptions?: RenderOptions,
) {
  const context = createWrapper(options);
  const result = render(ui, { wrapper: context.Wrapper, ...renderOptions });
  return { ...result, ...context };
}
