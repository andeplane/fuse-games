import { useCallback, useState } from "react";
import type { DiskEntry } from "../disk/diskEntries";
import { SYSTEM32_LOCATION } from "../disk/diskEntries";
import { driveOf, MY_COMPUTER } from "../disk/diskPath";
import { formatSize } from "../disk/fileTypes";
import { WINZIP_ERROR_MESSAGE } from "../disk/floppy";
import { decideOpen } from "./openEntry";
import {
  findShellFolder,
  namespaceAddress,
  isVirtualFolder,
  SYSTEM_FOLDER_TYPE,
  namespaceName,
} from "./shellNamespace";
import { formatModified } from "./sorting";
import { RICKROLL_PLAYER } from "./useExplorerNavigation";
import type { ExplorerServices } from "./useExplorerServices";
export const DELETE_ERROR_TITLE = "Error Deleting File";

export function deleteDeniedMessage(name: string): string {
  return `Cannot delete ${name}: Access is denied.\n\nMake sure the disk is not full or write-protected and that the file is not currently in use.`;
}

/** The text of the Properties box: what the Details columns say about one entry. */
export function propertiesMessage(entry: DiskEntry, address: string): string {
  return [
    `Type: ${entry.typeLabel}`,
    `Location: ${address}`,
    ...(entry.size === undefined ? [] : [`Size: ${formatSize(entry.size)}`]),
    ...(entry.modifiedAt === undefined
      ? []
      : [`Modified: ${formatModified(entry.modifiedAt)}`]),
    ...(entry.modified ? ["Attributes: Saved copy on this computer"] : []),
  ].join("\n");
}

type FileActions = Pick<
  ExplorerServices,
  "commands" | "deps" | "viewport" | "folders" | "openInNotepad"
>;
function useOpenEntry(
  { commands, deps, viewport, folders, openInNotepad }: FileActions,
  navigate: (target: string) => void,
) {
  const [winzip, setWinzip] = useState(false);
  const open = useCallback(
    (entry: DiskEntry) => {
      const shellFolder = findShellFolder(entry.location, folders);
      if (shellFolder) {
        shellFolder.open(commands, viewport);
        return;
      }
      const decision = decideOpen(entry);
      switch (decision.type) {
        case "navigate":
          navigate(decision.location);
          return;
        case "jokeFolder":
          // Behind a network password until someone on this desktop has given it (see `go`).
          navigate(decision.location);
          return;
        case "rickroll":
          commands.open(RICKROLL_PLAYER);
          return;
        case "winzip":
          setWinzip(true);
          return;
        case "notepad":
          openInNotepad(decision.path);
          return;
        case "image": {
          // Paint fetches the picture by URL and shows it read-only (Save downloads a copy).
          const fileName = decision.path.slice(
            decision.path.lastIndexOf("/") + 1,
          );
          void deps.source.imageUrl(decision.path).then(
            (sourceUrl) =>
              commands.open({ kind: "paint", fileName, sourceUrl }),
            (error: unknown) =>
              commands.showError(
                "Paint",
                `Paint cannot open ${fileName}: ${error instanceof Error ? error.message : String(error)}`,
              ),
          );
          return;
        }
        case "error":
          commands.showError(decision.title, decision.message);
          return;
      }
    },
    [navigate, deps.source, commands, openInNotepad, folders, viewport],
  );

  const activate = useCallback(
    (entry: DiskEntry) => {
      const shellFolder = findShellFolder(entry.location, folders);
      if (shellFolder) shellFolder.open(commands, viewport);
      else navigate(entry.location);
    },
    [folders, commands, viewport, navigate],
  );

  const winzipFailed = useCallback(() => {
    setWinzip(false);
    commands.showError("WinZip", WINZIP_ERROR_MESSAGE);
  }, [commands]);

  return {
    open,
    activate,
    winzip,
    winzipFailed,
    winzipCancel: () => setWinzip(false),
  };
}
export function useEntryActions(
  services: ExplorerServices,
  {
    location,
    parent,
    navigate,
    entries,
  }: {
    location: string;
    parent: string | undefined;
    navigate: (target: string) => void;
    entries: DiskEntry[];
  },
) {
  const launch = useOpenEntry(services, navigate);
  const { commands, deps, system32 } = services;
  const revert = useCallback(
    (entry: DiskEntry) => {
      if (driveOf(entry.location) === "C")
        void deps.overlay.remove(entry.location.slice(3));
      else void deps.overlay.remove(entry.location);
    },
    [deps.overlay],
  );

  const removeSystem32 = system32.remove;
  const deleteEntry = useCallback(
    (entry: DiskEntry) => {
      // The gag asks its own three questions; no confirm here.
      if (entry.location === SYSTEM32_LOCATION) removeSystem32();
      else if (entry.modified) revert(entry);
      else
        commands.showError(DELETE_ERROR_TITLE, deleteDeniedMessage(entry.name));
    },
    [removeSystem32, revert, commands],
  );

  const showProperties = useCallback(
    (entry: DiskEntry | undefined) => {
      const where = namespaceAddress(location);
      if (entry) {
        commands.showInfo(
          `${entry.name} Properties`,
          propertiesMessage(entry, where),
        );
        return;
      }
      const type = isVirtualFolder(location)
        ? SYSTEM_FOLDER_TYPE
        : parent === MY_COMPUTER
          ? "Drive"
          : "File Folder";
      commands.showInfo(
        `${namespaceName(location)} Properties`,
        `Type: ${type}\nLocation: ${where}\nContains: ${entries.length} object(s)`,
      );
    },
    [commands, location, parent, entries.length],
  );

  return { ...launch, revert, deleteEntry, showProperties };
}
