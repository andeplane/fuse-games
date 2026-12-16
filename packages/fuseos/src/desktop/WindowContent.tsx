import { FuseGameWindow } from "../fusegames/FuseGameWindow";
import { LauncherWindow } from "../launcher/LauncherWindow";
import { RoomGameWindow } from "../network/RoomGameWindow";
import { HallOfFameWindow } from "../halloffame/HallOfFameWindow";
import { GameWindow } from "../retro/GameWindow";
import { RetroFolderWindow } from "../retro/RetroFolderWindow";
import type { WindowState } from "../state/appState";
import { useWindowCommands } from "../windows/useWindowCommands";
import { utilityWindow } from "./utilityWindows";
import { networkWindow } from "./networkWindows";
export function WindowContent({
  window,
  active,
  onGameFrame,
}: {
  window: WindowState;
  active: boolean;
  onGameFrame: (windowId: string, element: HTMLIFrameElement | null) => void;
}) {
  const commands = useWindowCommands();
  switch (window.kind) {
    case "fusegame":
      return (
        <FuseGameWindow
          gameId={window.gameId}
          room={window.room}
          active={active}
          onActivate={() => commands.focus(window.id)}
          onFrame={(element) => onGameFrame(window.id, element)}
        />
      );
    case "roomgame":
      return (
        <RoomGameWindow
          gameId={window.gameId}
          code={window.code}
          active={active}
          onActivate={() => commands.focus(window.id)}
        />
      );
    case "retro":
      return (
        <GameWindow
          windowId={window.id}
          game={window.game}
          active={active}
          onActivate={() => commands.focus(window.id)}
        />
      );
    case "retroFolder":
      return <RetroFolderWindow windowId={window.id} />;
    case "dialog":
      // Drawn by the modal layer in `WindowHost`, never in a window frame.
      return null;
    case "winamp":
      // Frameless: `WinampPlayer` draws it on the desktop layer, not in a frame.
      return null;
    case "launcher":
      return <LauncherWindow windowId={window.id} active={active} />;
    case "halloffame":
      return <HallOfFameWindow windowId={window.id} gameId={window.gameId} />;
    case "network":
    case "napster":
    case "mirc":
    case "dcpp":
    case "dialup":
    case "friends":
    case "im":
      return networkWindow(window);
    default:
      return utilityWindow(window);
  }
}
