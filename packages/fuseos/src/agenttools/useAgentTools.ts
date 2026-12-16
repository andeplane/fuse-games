import { useContext, useMemo, useRef } from "react";

import { useDiskDeps } from "../disk/useDisk";
import { useEditorCommands } from "../notepadpp/editorCommands";
import { ScreenSaverContext } from "../screensaver/screenSaverContext";
import { WindowManagerContext } from "../windows/windowManagerContext";

import type { AgentOs } from "./agentOs";
import { AgentRunContext } from "./agentRunContext";
import type { AgentTool } from "./agentTool";
import { createAgentTools } from "./createAgentTools";
import { createDiskPort } from "./diskPort";
import type { AgentEditUndo } from "./diskTools";
import { useAgentDesktop, desktopPorts } from "./desktopPorts";
import { useGameServices, gamePorts } from "./gamePorts";

/**
 * The real desktop behind Clippy's tools. The ports read the desktop as it is when a tool runs, not as it was
 * when the tools were built: every render refreshes `live`, so a step sees the window the step before opened.
 */
export function useAgentOs(): AgentOs {
  const { state, commands, ui, effects } = useAgentDesktop();
  const { games, launcher, openExternal, analytics, winamp } =
    useGameServices();
  const screenSaver = useContext(ScreenSaverContext);
  const { viewport } = useContext(WindowManagerContext);
  const diskDeps = useDiskDeps();
  const editor = useEditorCommands();
  const run = useContext(AgentRunContext);

  const live = useRef({ state, ui, effects, launcher, screenSaver, editor });
  live.current = { state, ui, effects, launcher, screenSaver, editor };
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  return useMemo<AgentOs>(() => {
    const { windows, startMenu, display, wallpaper } = desktopPorts({
      live,
      games,
      commands,
      viewportRef,
    });
    const {
      targets,
      games: gameActions,
      music,
    } = gamePorts({ live, games, commands, openExternal, analytics, winamp });
    return {
      windows,
      startMenu,
      targets,
      games: gameActions,
      disk: createDiskPort(diskDeps),
      editor: {
        open: (path) => live.current.editor.open(path),
        readFile: (path) => live.current.editor.readFile(path),
        writeFile: (path, content) =>
          live.current.editor.writeFile(path, content),
        listModified: () => live.current.editor.listModified(),
        revert: (path) => live.current.editor.revert(path),
      },
      music,
      display,
      wallpaper,
      screenSaver: {
        active: () => live.current.screenSaver.snapshot.active,
        preview: () => live.current.screenSaver.controls.preview(),
      },
      ...(run ? { run } : {}),
    };
  }, [commands, games, openExternal, analytics, winamp, diskDeps, run]);
}

/** Clippy's typed tools over the real desktop; the last edit's undo outlives a turn. */
export function useAgentTools(): { os: AgentOs; tools: readonly AgentTool[] } {
  const os = useAgentOs();
  const undo = useRef<AgentEditUndo | undefined>(undefined);
  return useMemo(() => ({ os, tools: createAgentTools(os, undo) }), [os]);
}
