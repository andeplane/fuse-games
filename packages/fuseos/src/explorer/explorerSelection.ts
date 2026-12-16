import type { KeyboardEvent } from "react";
import { useCallback } from "react";
import type { DiskEntry } from "../disk/diskEntries";
import { driveOf } from "../disk/diskPath";
import { formatSize } from "../disk/fileTypes";
import { matchShortcut } from "../lib/shortcuts";
import type { ExplorerServices } from "./useExplorerServices";
import type { ExplorerViewModel } from "./useExplorerViewModel";
type Selection = { entries: DiskEntry[]; selectedEntry: DiskEntry | undefined };
export function explorerStatus(
  { entries, selectedEntry }: Selection,
  {
    manifest,
    location,
    seeking,
  }: {
    manifest: ExplorerServices["manifest"];
    location: string;
    seeking: boolean;
  },
) {
  const busy =
    manifest.status === "loading" && driveOf(location) === "C"
      ? "Reading drive C:..."
      : seeking
        ? "Reading drive A:..."
        : undefined;
  const error =
    manifest.status === "error" && driveOf(location) === "C"
      ? manifest.message
      : undefined;

  const shown = busy || error ? [] : entries;
  const statusText =
    busy ??
    (selectedEntry ? "1 object(s) selected" : `${shown.length} object(s)`);
  // The middle panel: the selection's size, or the files of the folder added up.
  const sizes = (selectedEntry ? [selectedEntry] : shown).flatMap((entry) =>
    entry.size === undefined ? [] : [entry.size],
  );
  const statusSize =
    sizes.length === 0
      ? ""
      : formatSize(sizes.reduce((total, size) => total + size, 0));
  // The zone, as Windows calls it: C: is a copy of the repository at one commit, the rest is this computer.
  const fromRepository =
    manifest.status === "ready" && driveOf(location) === "C";
  const statusZone = fromRepository
    ? `${manifest.manifest.repo} @ ${manifest.manifest.sha.slice(0, 7)}`
    : "My Computer";
  return {
    shown,
    busy,
    error,
    statusText,
    statusSize,
    statusZone,
    fromRepository,
  };
}
/** Arrow keys select an end of the list if no entry is selected and otherwise stop at its edges. */
export function moveSelection(
  key: string,
  entries: readonly DiskEntry[],
  selected: string | null,
) {
  const forwardKey = key === "ArrowDown" || key === "ArrowRight";
  const index = entries.findIndex((entry) => entry.location === selected);
  const next =
    index < 0
      ? entries[forwardKey ? 0 : entries.length - 1]
      : entries[
          Math.max(
            0,
            Math.min(entries.length - 1, index + (forwardKey ? 1 : -1)),
          )
        ];
  return next;
}
type ExplorerShortcuts = Pick<
  ExplorerViewModel,
  "up" | "open" | "showProperties" | "deleteEntry"
>;
/** Entry commands take precedence over list movement. Only consume a browser key for an available action. */
function entryCommand(
  event: KeyboardEvent<HTMLElement>,
  selectedEntry: DiskEntry | undefined,
  { up, open, showProperties, deleteEntry }: ExplorerShortcuts,
) {
  if (matchShortcut(event, "explorer.up")) {
    event.preventDefault();
    up();
    return true;
  }
  if (matchShortcut(event, "explorer.properties")) {
    event.preventDefault();
    showProperties(selectedEntry);
    return true;
  }
  if (matchShortcut(event, "explorer.open")) {
    if (!selectedEntry) return true;
    event.preventDefault();
    open(selectedEntry);
    return true;
  }
  if (matchShortcut(event, "explorer.delete")) {
    if (!selectedEntry || selectedEntry.kind === "drive") return true;
    event.preventDefault();
    deleteEntry(selectedEntry);
    return true;
  }
  return false;
}
export function useEntryShortcuts(
  { entries, selectedEntry }: Selection,
  { up, open, showProperties, deleteEntry }: ExplorerShortcuts,
  selected: string | null,
  setSelected: (entry: string | null) => void,
) {
  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (
        entryCommand(event, selectedEntry, {
          up,
          open,
          showProperties,
          deleteEntry,
        })
      )
        return;
      if (matchShortcut(event, "explorer.clearSelection")) {
        setSelected(null);
        return;
      }
      if (
        !["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(event.key)
      )
        return;
      // explorer.moveSelection: one branching handler for all four arrows (see lib/shortcuts.ts).
      event.preventDefault();
      const next = moveSelection(event.key, entries, selected);
      if (next) setSelected(next.location);
    },
    [
      up,
      open,
      showProperties,
      deleteEntry,
      selectedEntry,
      entries,
      selected,
      setSelected,
    ],
  );
  return onKeyDown;
}
