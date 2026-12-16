import type { KeyboardEvent } from "react";
import { useCallback, useMemo, useState } from "react";
import type { DiskEntry } from "../disk/diskEntries";
import { MY_COMPUTER } from "../disk/diskPath";
import type { IconName } from "../ui/icons";
import type { MenuPosition } from "../windows/menuPosition";
import type { AddressPlace } from "./AddressBar";
import {
  explorerTitle,
  findShellFolder,
  isVirtualFolder,
  listNamespace,
  namespaceAddress,
  namespaceAncestors,
  namespaceIcon,
  namespaceName,
} from "./shellNamespace";
import type { SortColumn, SortSpec } from "./sorting";
import { DEFAULT_SORT, sortEntries, toggleSort } from "./sorting";
import { useExplorerServices } from "./useExplorerServices";
import {
  useExplorerNavigation,
  type PasswordPrompt,
} from "./useExplorerNavigation";
import { useEntryActions } from "./useExplorerEntries";
import { explorerStatus, useEntryShortcuts } from "./explorerSelection";
export {
  ADDRESS_NOT_FOUND_TITLE,
  addressNotFoundMessage,
  isInJokeFolder,
  type PasswordPrompt,
  RICKROLL_PLAYER,
} from "./useExplorerNavigation";
export {
  DELETE_ERROR_TITLE,
  deleteDeniedMessage,
  propertiesMessage,
} from "./useExplorerEntries";
export type ExplorerViewMode = "large" | "small" | "list" | "details";

/** View > Large Icons, Small Icons, List, Details: the order the Views button steps through. */
export const VIEW_MODES: readonly { mode: ExplorerViewMode; label: string }[] =
  [
    { mode: "large", label: "Large Icons" },
    { mode: "small", label: "Small Icons" },
    { mode: "list", label: "List" },
    { mode: "details", label: "Details" },
  ];

/** The All Folders pane as Explorer first opens it: a third of a 640px screen. */
export const DEFAULT_FOLDERS_WIDTH = 196;

const NEXT_VIEW_MODE: Record<ExplorerViewMode, ExplorerViewMode> = {
  large: "small",
  small: "list",
  list: "details",
  details: "large",
};

/** One step of the Back or Forward button's drop-down. */
export type HistoryStep = { label: string; onSelect: () => void };

export type ExplorerContextMenu = {
  entry: DiskEntry | undefined;
  position: MenuPosition;
};

export type ExplorerViewModel = {
  location: string;
  address: string;
  addressIcon: IconName;
  title: string;
  entries: DiskEntry[];
  /** The listing is not ready: the manifest is loading, or A: is seeking. */
  busy: string | undefined;
  /** The manifest could not be read; `retry` asks again. */
  error: string | undefined;
  retry: () => void;
  selected: DiskEntry | undefined;
  select: (entry: DiskEntry | undefined) => void;
  open: (entry: DiskEntry) => void;
  openAddress: (text: string) => void;
  navigate: (location: string) => void;
  /** A click in the folder tree: go there, or run the program a system folder stands for. */
  activate: (entry: DiskEntry) => void;
  back: () => void;
  forward: () => void;
  up: () => void;
  /** Where Back and Forward would go, nearest first, for their drop-downs. */
  backSteps: HistoryStep[];
  forwardSteps: HistoryStep[];
  /** The Address drop-down: the Desktop, My Computer, the drives and the way down to this folder. */
  places: AddressPlace[];
  canBack: boolean;
  canForward: boolean;
  canUp: boolean;
  viewMode: ExplorerViewMode;
  setViewMode: (mode: ExplorerViewMode) => void;
  /** The Views button itself: the next view in the list. */
  cycleViewMode: () => void;
  sort: SortSpec;
  sortBy: (column: SortColumn) => void;
  foldersPane: boolean;
  toggleFoldersPane: () => void;
  foldersWidth: number;
  setFoldersWidth: (width: number) => void;
  expanded: ReadonlySet<string>;
  toggleExpanded: (location: string) => void;
  /** Folders and drives under a location, for the tree. */
  childrenOf: (location: string) => DiskEntry[];
  contextMenu: ExplorerContextMenu | undefined;
  openContextMenu: (
    entry: DiskEntry | undefined,
    position: MenuPosition,
  ) => void;
  closeContextMenu: () => void;
  winzip: boolean;
  winzipFailed: () => void;
  winzipCancel: () => void;
  /** File > Revert to original on a modified file. */
  revert: (entry: DiskEntry) => void;
  /** Delete: SYSTEM32 starts the gag's questions; a saved copy goes back to the original; anything else is on a read-only disk. */
  deleteEntry: (entry: DiskEntry) => void;
  /** A:\\porn's "Enter Network Password" box, while it is up; null otherwise. */
  password: PasswordPrompt | null;
  /** OK in the password box: a wrong one gets the error box (the box stays up), the right one logs on. */
  submitPassword: (text: string) => "granted" | "denied";
  cancelPassword: () => void;
  /** Properties of an entry, or of this folder when there is none. */
  showProperties: (entry: DiskEntry | undefined) => void;
  /** Status bar fields. */
  statusText: string;
  statusSize: string;
  statusZone: string;
  statusZoneIcon: IconName;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  close: () => void;
};

export function useExplorerViewModel(
  windowId: string,
  location: string,
): ExplorerViewModel {
  const services = useExplorerServices();
  const { manifest, commands, overlayPaths, system32, folders } = services;
  const {
    selected,
    setSelected,
    expanded,
    setExpanded,
    history,
    navigate,
    openAddress,
    parent,
    up,
    back,
    forward,
    backSteps,
    forwardSteps,
    seeking,
    password,
    submitPassword,
    cancelPassword,
  } = useExplorerNavigation(windowId, location, services);
  const [viewMode, setViewMode] = useState<ExplorerViewMode>("list");
  const [sort, setSort] = useState<SortSpec>(DEFAULT_SORT);
  const [foldersPane, setFoldersPane] = useState(true);
  const [foldersWidth, setFoldersWidth] = useState(DEFAULT_FOLDERS_WIDTH);
  const [contextMenu, setContextMenu] = useState<
    ExplorerContextMenu | undefined
  >(undefined);
  const tree = manifest.status === "ready" ? manifest.tree : undefined;
  const committedAt =
    manifest.status === "ready" ? manifest.manifest.committedAt : "";
  const system32Present = system32.present;
  const listingInputs = useMemo(
    () => ({ tree, committedAt, overlayPaths, system32Present }),
    [tree, committedAt, overlayPaths, system32Present],
  );

  const entries = useMemo(() => {
    const listed = listNamespace(location, listingInputs, folders);
    // The Desktop and My Computer keep Windows' own order until a column is clicked.
    return isVirtualFolder(location) && sort === DEFAULT_SORT
      ? listed
      : sortEntries(listed, sort);
  }, [location, listingInputs, folders, sort]);
  const childrenOf = useCallback(
    (parent: string) =>
      listNamespace(parent, listingInputs, folders).filter(
        (entry) => entry.kind !== "file",
      ),
    [listingInputs, folders],
  );

  const {
    open,
    activate,
    winzip,
    winzipFailed,
    winzipCancel,
    revert,
    deleteEntry,
    showProperties,
  } = useEntryActions(services, { location, parent, navigate, entries });
  const selectedEntry = entries.find((entry) => entry.location === selected);
  const selection = { entries, selectedEntry };
  const onKeyDown = useEntryShortcuts(
    selection,
    { up, open, showProperties, deleteEntry },
    selected,
    setSelected,
  );
  const {
    shown,
    busy,
    error,
    statusText,
    statusSize,
    statusZone,
    fromRepository,
  } = explorerStatus(selection, { manifest, location, seeking });
  // The way down to this folder, then the other places directly under My Computer.
  const trail = namespaceAncestors(location);
  const places: AddressPlace[] = [
    ...trail,
    ...childrenOf(MY_COMPUTER)
      .map((entry) => entry.location)
      .filter(
        (place) =>
          !trail.includes(place) &&
          findShellFolder(place, folders) === undefined,
      ),
  ].map((place) => ({
    label: namespaceName(place),
    onSelect: () => navigate(place),
  }));

  return {
    location,
    address: namespaceAddress(location),
    addressIcon: namespaceIcon(location),
    title: explorerTitle(location),
    entries: shown,
    busy,
    error,
    retry: manifest.retry,
    selected: selectedEntry,
    select: (entry) => setSelected(entry?.location ?? null),
    open,
    openAddress,
    navigate,
    activate,
    back,
    forward,
    up,
    backSteps,
    forwardSteps,
    places,
    canBack: history.back.length > 0,
    canForward: history.forward.length > 0,
    canUp: parent !== undefined,
    viewMode,
    setViewMode,
    cycleViewMode: () => setViewMode((current) => NEXT_VIEW_MODE[current]),
    sort,
    sortBy: (column) => setSort((current) => toggleSort(current, column)),
    foldersPane,
    toggleFoldersPane: () => setFoldersPane((open) => !open),
    foldersWidth,
    setFoldersWidth,
    expanded,
    toggleExpanded: (target) =>
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(target)) next.delete(target);
        else next.add(target);
        return next;
      }),
    childrenOf,
    contextMenu,
    openContextMenu: (entry, position) => {
      if (entry) setSelected(entry.location);
      setContextMenu({ entry, position });
    },
    closeContextMenu: () => setContextMenu(undefined),
    winzip,
    winzipFailed,
    winzipCancel,
    revert,
    deleteEntry,
    password,
    submitPassword,
    cancelPassword,
    showProperties,
    statusText,
    statusSize,
    statusZone,
    statusZoneIcon: fromRepository ? "drive" : "computer",
    onKeyDown,
    close: () => commands.close(windowId),
  };
}
