import { useContext, useMemo } from "react";
import { DesktopUiContext } from "../desktop/desktopUiContext";
import { StartMenuRegistryContext } from "../desktop/startMenuRegistry";
import { useDiskDeps, useDiskManifest, useOverlayPaths } from "../disk/useDisk";
import { useOpenInNotepad } from "../notepadpp/useOpenInNotepad";
import { usePlaySystemSound } from "../sounds/useSystemSound";
import { useAppState } from "../state/useAppState";
import { useSystem32Folder } from "../system32/explorerContract";
import { useWindowCommands } from "../windows/useWindowCommands";
import { WindowManagerContext } from "../windows/windowManagerContext";
import { shellFolders } from "./shellNamespace";
export function useExplorerServices() {
  const { dispatch } = useAppState();
  const commands = useWindowCommands();
  const deps = useDiskDeps();
  const manifest = useDiskManifest();
  const overlayPaths = useOverlayPaths(deps.overlay);
  const openInNotepad = useOpenInNotepad();
  const playSystemSound = usePlaySystemSound();
  const registrations = useContext(StartMenuRegistryContext);
  const { viewport } = useContext(WindowManagerContext);
  const system32 = useSystem32Folder();
  const { assistantDispatch } = useContext(DesktopUiContext);
  const folders = useMemo(() => shellFolders(registrations), [registrations]);
  return {
    dispatch,
    commands,
    deps,
    manifest,
    overlayPaths,
    openInNotepad,
    playSystemSound,
    viewport,
    system32,
    assistantDispatch,
    folders,
  };
}
export type ExplorerServices = ReturnType<typeof useExplorerServices>;
