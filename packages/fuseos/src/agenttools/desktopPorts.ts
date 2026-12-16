import { useContext } from "react";
import { DesktopUiContext } from "../desktop/desktopUiContext";
import { windowMeta } from "../desktop/windowMeta";
import { DisplayEffectsContext } from "../display/effects/displayEffectsContext";
import { openLauncher } from "../launcher/useOpenLauncher";
import { useAppState } from "../state/useAppState";
import { useWindowCommands } from "../windows/useWindowCommands";
import type { AgentOs, WindowInfo } from "./agentOs";
import type { WindowManager } from "../windows/windowManagerContext";
import type { FuseGameRegistry } from "../fusegames/registry";
export function useAgentDesktop() {
  const { state } = useAppState();
  const commands = useWindowCommands();
  const ui = useContext(DesktopUiContext);
  const effects = useContext(DisplayEffectsContext);
  return { state, commands, ui, effects };
}

type Desktop = ReturnType<typeof useAgentDesktop>;
export function desktopPorts({
  live,
  games,
  commands,
  viewportRef,
}: {
  live: { current: Omit<Desktop, "commands"> };
  games: FuseGameRegistry;
  commands: Desktop["commands"];
  viewportRef: { current: WindowManager["viewport"] };
}): Pick<AgentOs, "windows" | "startMenu" | "display" | "wallpaper"> {
  const windows = (): WindowInfo[] => {
    const all = live.current.state.windows;
    const top = [...all].reverse().find((window) => !window.minimized);
    return all.map((window) => ({
      id: window.id,
      kind: window.kind,
      title: windowMeta(window, games).title,
      minimized: window.minimized,
      maximized: window.maximized,
      focused: window === top,
    }));
  };
  return {
    windows: {
      list: windows,
      open: (content) => {
        // The launcher has an id and a size rule of its own.
        if (content.kind === "launcher")
          openLauncher(commands, viewportRef.current);
        else commands.open(content);
      },
      close: commands.close,
      focus: commands.focus,
      minimize: commands.minimize,
      toggleMaximize: commands.toggleMaximize,
      showInfo: commands.showInfo,
    },
    startMenu: {
      isOpen: () => live.current.ui.startMenuOpen,
      setOpen: (open) => live.current.ui.setStartMenuOpen(open),
    },
    display: {
      get: () => ({
        colorMode: live.current.ui.colorMode,
        resolution: live.current.ui.desktopArea,
        crt: live.current.effects.effects.crt,
        curvature: live.current.effects.effects.curvature,
        scheme: live.current.effects.effects.scheme,
        largeFonts: live.current.ui.largeFonts,
      }),
      setColorMode: (mode) => live.current.ui.setColorMode(mode),
      setResolution: (area) => live.current.ui.setDesktopArea(area),
      setCrt: (mode) => live.current.effects.setCrt(mode),
      setCurvature: (on) => live.current.effects.setCurvature(on),
      setScheme: (scheme) => live.current.effects.setScheme(scheme),
      setLargeFonts: (large) => live.current.ui.setLargeFonts(large),
    },
    wallpaper: {
      get: () => ({
        color: live.current.ui.backgroundColor,
        hasPicture: live.current.ui.wallpaper !== undefined,
      }),
      setColor: (hex) => live.current.ui.setBackgroundColor(hex),
    },
  };
}
