import type { PaintControls } from "../paint/paintControls";
import type { PaintDeps } from "../paint/paintDepsContext";
import { PaintDepsContext } from "../paint/paintDepsContext";
import {
  MemoryPaintPrefsStore,
  PaintPrefsStoreContext,
} from "../paint/paintPrefsStore";
import { PaintRegistryContext } from "../paint/paintRegistryContext";
import { FakePaintFileDeps } from "./paintFiles";
import { FakePaintSurface } from "./paintSurface";
import { provider } from "./testProvider";
/** Paint deps that never touch a canvas, a file picker or downloads; every surface created is collected in `surfaces`. */
export function createTestPaintDeps(
  surfaces: FakePaintSurface[],
  overrides: Partial<PaintDeps> = {},
): PaintDeps {
  return {
    createSurface: vi.fn(() => {
      const surface = new FakePaintSurface();
      surfaces.push(surface);
      return surface;
    }),
    files: new FakePaintFileDeps(),
    ...overrides,
  };
}

export type PaintOptions = {
  paintDeps?: Partial<PaintDeps>;
  paintPrefs?: MemoryPaintPrefsStore;
};
export function createPaintFixture(options: PaintOptions) {
  const surfaces: FakePaintSurface[] = [];
  const paintDeps = createTestPaintDeps(surfaces, options.paintDeps);
  const paintPrefs = options.paintPrefs ?? new MemoryPaintPrefsStore();
  const paintRegistry = new Map<string, PaintControls>();
  return {
    surfaces,
    paintDeps,
    paintPrefs,
    paintRegistry,
    paintDepsProviders: [
      provider(PaintDepsContext, paintDeps),
      provider(PaintPrefsStoreContext, paintPrefs),
      provider(PaintRegistryContext, paintRegistry),
    ],
  };
}
