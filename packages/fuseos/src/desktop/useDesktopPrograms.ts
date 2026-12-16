import { useCallback, useContext } from "react";

import { MY_COMPUTER } from "../disk/diskPath";
import { FuseGamesContext } from "../fusegames/registry";
import { useFuseGameLauncher } from "../fusegames/useFuseGameLauncher";
import { LAUNCHER_TITLE } from "../launcher/launcherFacts";
import { useOpenLauncher } from "../launcher/useOpenLauncher";
import { openNetworkNeighborhood } from "../network/openNetworkNeighborhood";
import { DOS_GAMES_TITLE } from "../retro/RetroFolderWindow";
import { useGameLaunch } from "../settings/useGameLaunch";
import { useDialUpCommands } from "../sounds/dialup/useDialUpCommands";
import type { useWindowCommands } from "../windows/useWindowCommands";
import type { DesktopIconModel } from "./useDesktopViewModel";
/** The ordered desktop shortcuts and commands used by the desktop and its menus. */
export function useDesktopPrograms(
  commands: ReturnType<typeof useWindowCommands>,
) {
  // For the programs that need the network: the first opened by hand dials in first.
  const online = useDialUpCommands();
  const games = useContext(FuseGamesContext);
  const launcher = useFuseGameLauncher();
  // Re-renders the icons when the Games applet changes where games open (the shortcut arrow on the tiles).
  const { launch } = useGameLaunch();
  const openLauncher = useOpenLauncher();

  // A window here (focused rather than duplicated) or a browser tab, as the Games applet says.
  const openFuseGame = launcher.launch;
  // Single-instance windows (Winamp, the wallpaper picker, Fusteam) are the reducer's business: `open` focuses an existing one.
  const openWallpaper = useCallback(
    () => commands.open({ kind: "wallpaper" }),
    [commands],
  );
  const openPaint = useCallback(
    () => commands.open({ kind: "paint" }),
    [commands],
  );
  const openWinamp = useCallback(
    () => commands.open({ kind: "winamp" }),
    [commands],
  );
  const openControlPanel = useCallback(
    () => commands.open({ kind: "controlpanel", applet: "home" }),
    [commands],
  );

  // Windows 98's own order down the first column: the computer and the network, then the folders and
  // programs. The grid wraps into further columns, so a long list of games never runs off the screen.
  const icons: DesktopIconModel[] = [
    {
      id: "my-computer",
      label: "My Computer",
      icon: "computer",
      open: () => commands.open({ kind: "explorer", location: MY_COMPUTER }),
    },
    {
      id: "network-neighborhood",
      label: "Network Neighborhood",
      icon: "network",
      open: () => openNetworkNeighborhood(online),
    },
    {
      // The yellow folder: DOOM, Wolfenstein 3D, Commander Keen and Duke Nukem 3D, with the Windows games under them.
      id: "dos-games",
      label: DOS_GAMES_TITLE,
      icon: "folder",
      open: () => commands.open({ kind: "retroFolder" }),
    },
    {
      id: "fusteam",
      label: LAUNCHER_TITLE,
      icon: "fusteam",
      open: openLauncher,
    },
    ...games.games.map((game) => ({
      id: `game:${game.id}`,
      label: game.name,
      icon:
        games.icon(game) ??
        ({ kind: "tile", mark: game.mark, accent: game.accent } as const),
      shortcut: launch === "tab",
      open: () => openFuseGame(game.id),
    })),
    { id: "paint", label: "Paint", icon: "paint", open: openPaint },
    { id: "winamp", label: "Winamp", icon: "winamp", open: openWinamp },
    {
      id: "mirc",
      label: "mIRC",
      icon: "mirc",
      open: () => commands.open({ kind: "mirc" }),
    },
    {
      id: "napster",
      label: "Napster",
      icon: "napster",
      open: () => commands.open({ kind: "napster" }),
    },
    {
      id: "dcpp",
      label: "DC++",
      icon: "dcpp",
      open: () => commands.open({ kind: "dcpp" }),
    },
    {
      id: "control-panel",
      label: "Control Panel",
      icon: "settings",
      open: openControlPanel,
    },
  ];

  return {
    icons,
    openFuseGame,
    openWallpaper,
    openPaint,
    openWinamp,
    openControlPanel,
    openLauncher,
  };
}
