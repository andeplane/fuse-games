import { DiskDepsContext } from "../disk/diskDepsContext";
import { EditorDepsContext } from "../notepadpp/editorDeps";
import {
  MemoryRecycleBinStore,
  RecycleBinStoreContext,
} from "../recyclebin/recycleBinStore";
import type { TestDiskDeps, TestDiskOptions } from "./disk";
import { createTestDiskDeps } from "./disk";
import type { FakeEditor } from "./editor";
import { createFakeEditorDeps } from "./editor";
import { provider } from "./testProvider";

export type DiskOptions = {
  /** Defaults to the fixture repository with an empty overlay and an instant floppy seek. */
  disk?: TestDiskOptions;
  diskDeps?: TestDiskDeps;
  /** Defaults to a full bin. */
  recycleBinStore?: MemoryRecycleBinStore;
};
export function createDiskFixture(options: DiskOptions) {
  const diskDeps = options.diskDeps ?? createTestDiskDeps(options.disk);
  const editors: FakeEditor[] = [];
  const editorDeps = createFakeEditorDeps(editors);
  const recycleBinStore =
    options.recycleBinStore ?? new MemoryRecycleBinStore();
  return {
    diskDeps,
    editors,
    recycleBinStore,
    diskDepsProviders: [
      provider(DiskDepsContext, diskDeps),
      provider(EditorDepsContext, editorDeps),
    ],
    recycleBinStoreProviders: [
      provider(RecycleBinStoreContext, recycleBinStore),
    ],
  };
}
