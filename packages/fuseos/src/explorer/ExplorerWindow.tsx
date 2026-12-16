import type { KeyboardEvent } from "react";
import { ContextMenu } from "../windows/ContextMenu";
import {
  isContextMenuKey,
  menuPositionAt,
  menuPositionFor,
} from "../windows/menuPosition";
import { useWindowCommands } from "../windows/useWindowCommands";

import { DetailsView } from "./DetailsView";
import "./explorer.css";
import { FolderTree } from "./FolderTree";
import { IconView } from "./IconView";
import { Splitter } from "./Splitter";
import { StatusBar } from "./StatusBar";
import { entryMenuItems, ExplorerToolbar } from "./ExplorerToolbar";
import { useExplorerViewModel } from "./useExplorerViewModel";
import { NetworkPasswordDialog } from "./NetworkPasswordDialog";
import { WinZipDialog } from "./WinZipDialog";

export type ExplorerWindowProps = { windowId: string; location: string };

export function ExplorerWindow({ windowId, location }: ExplorerWindowProps) {
  const vm = useExplorerViewModel(windowId, location);
  const commands = useWindowCommands();
  const selected = vm.selected;

  /** Keyboard access to the context menu: next to the selected entry, or in the pane's corner. */
  const onPaneKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!isContextMenuKey(event)) {
      vm.onKeyDown(event);
      return;
    }
    event.preventDefault();
    const target = selected
      ? event.currentTarget.querySelector('[aria-selected="true"]')
      : null;
    vm.openContextMenu(
      selected,
      menuPositionFor(target ?? event.currentTarget),
    );
  };

  return (
    <div className="explorer">
      <ExplorerToolbar vm={vm} commands={commands} />
      <div className="explorer-panes">
        {vm.foldersPane ? (
          <>
            <FolderTree
              width={vm.foldersWidth}
              currentLocation={vm.location}
              expanded={vm.expanded}
              childrenOf={vm.childrenOf}
              onToggle={vm.toggleExpanded}
              onActivate={vm.activate}
              onClose={vm.toggleFoldersPane}
            />
            <Splitter
              label="Resize folders"
              value={vm.foldersWidth}
              min={96}
              max={600}
              onChange={vm.setFoldersWidth}
            />
          </>
        ) : null}
        <div
          className="explorer-contents"
          tabIndex={0}
          aria-label="Folder contents"
          onKeyDown={onPaneKeyDown}
          onClick={(event) => {
            if (event.target === event.currentTarget) vm.select(undefined);
          }}
          onContextMenu={(event) => {
            // Entries stop propagation, so this is the empty space of the pane.
            event.preventDefault();
            vm.openContextMenu(undefined, menuPositionAt(event));
          }}
        >
          {vm.error ? (
            <div className="explorer-notice">
              <p>Drive C: is not ready: {vm.error}</p>
              <button type="button" onClick={vm.retry}>
                Retry
              </button>
            </div>
          ) : vm.busy ? (
            <p className="explorer-notice">{vm.busy}</p>
          ) : vm.entries.length === 0 ? (
            <p className="explorer-notice explorer-notice-empty">
              This folder is empty.
            </p>
          ) : vm.viewMode === "details" ? (
            <DetailsView
              entries={vm.entries}
              selected={selected?.location ?? null}
              sort={vm.sort}
              onSelect={vm.select}
              onOpen={vm.open}
              onSort={vm.sortBy}
              onContextMenu={vm.openContextMenu}
            />
          ) : (
            <IconView
              entries={vm.entries}
              selected={selected?.location ?? null}
              layout={vm.viewMode}
              onSelect={vm.select}
              onOpen={vm.open}
              onContextMenu={vm.openContextMenu}
            />
          )}
        </div>
      </div>
      <StatusBar
        text={vm.statusText}
        size={vm.statusSize}
        zone={vm.statusZone}
        zoneIcon={vm.statusZoneIcon}
      />
      {vm.contextMenu ? (
        <ContextMenu
          label="Context menu"
          position={vm.contextMenu.position}
          items={entryMenuItems(vm, commands)}
          onClose={vm.closeContextMenu}
        />
      ) : null}
      {vm.password ? (
        <NetworkPasswordDialog
          prompt={vm.password}
          onSubmit={vm.submitPassword}
          onCancel={vm.cancelPassword}
        />
      ) : null}
      {vm.winzip ? (
        <WinZipDialog onFail={vm.winzipFailed} onCancel={vm.winzipCancel} />
      ) : null}
    </div>
  );
}
