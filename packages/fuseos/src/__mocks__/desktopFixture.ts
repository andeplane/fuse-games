import type { MediaDeps } from "../controlpanel/mediaDepsContext";
import { MediaDepsContext } from "../controlpanel/mediaDepsContext";
import type { DesktopDeps } from "../desktop/desktopDepsContext";
import { DesktopDepsContext } from "../desktop/desktopDepsContext";
import type { AppState, WindowContent } from "../state/appState";
import { DEFAULT_STATE } from "../state/appState";
import type { AppStateDeps } from "../state/appStateContext";
import { AppStateDepsContext } from "../state/appStateContext";
import type { StateStore } from "../state/stateStore";
import { MemoryStateStore } from "../state/stateStore";
import { PlainWindowFrame } from "../windows/PlainWindowFrame";
import type { WindowsDeps } from "../windows/windowsDepsContext";
import { WindowsDepsContext } from "../windows/windowsDepsContext";
import { Y2kDepsContext } from "../y2k/y2kDeps";
import { createTestY2kDeps } from "../y2k/y2kFakes";
import { provider } from "./testProvider";
export const immediateAppStateDeps: AppStateDeps = {
  setTimeout: (callback) => {
    callback();
    return globalThis.setTimeout(() => undefined, 0);
  },
  clearTimeout: () => undefined,
  syncDelayMs: 0,
  focusedGame: () => undefined,
};

export const testWindowsDeps: WindowsDeps = {
  WindowFrame: PlainWindowFrame,
  getViewport: () => ({ width: 1280, height: 800 }),
  subscribeViewport: () => () => undefined,
};

export function createTestDesktopDeps(
  overrides: Partial<DesktopDeps> = {},
): DesktopDeps {
  return {
    now: () => Date.UTC(1998, 5, 25, 12, 34),
    subscribeClock: () => () => undefined,
    reload: vi.fn(),
    openExternal: vi.fn(),
    isApplePlatform: () => false,
    ...overrides,
  };
}

export function createTestMediaDeps(
  overrides: Partial<MediaDeps> = {},
): MediaDeps {
  return {
    readImageFile: vi.fn(async () => "data:image/jpeg;base64,FILE"),
    openCamera: vi.fn(
      async () =>
        ({ getTracks: () => [] }) as Partial<MediaStream> as MediaStream,
    ),
    captureFrame: vi.fn(async () => "data:image/jpeg;base64,PHOTO"),
    cameraAvailable: () => true,
    ...overrides,
  };
}

export type DesktopOptions = {
  /** The stored state the desktop boots from; default empty. */
  initialState?: AppState;
  /** A store of the test's own (a boot decorator, say); wins over `initialState`. */
  store?: StateStore;
  /** What a deep link asked for. */
  initialOpen?: readonly WindowContent[];
  desktopDeps?: Partial<DesktopDeps>;
  mediaDeps?: Partial<MediaDeps>;
};
export function createDesktopFixture(options: DesktopOptions) {
  const store =
    options.store ??
    new MemoryStateStore(options.initialState ?? DEFAULT_STATE);
  const desktopDeps = createTestDesktopDeps(options.desktopDeps);
  const mediaDeps = createTestMediaDeps(options.mediaDeps);
  return {
    store,
    desktopDeps,
    mediaDeps,
    appStateDepsProviders: [
      provider(AppStateDepsContext, immediateAppStateDeps),
      provider(WindowsDepsContext, testWindowsDeps),
      provider(DesktopDepsContext, desktopDeps),
      provider(Y2kDepsContext, createTestY2kDeps()),
      provider(MediaDepsContext, mediaDeps),
    ],
  };
}
