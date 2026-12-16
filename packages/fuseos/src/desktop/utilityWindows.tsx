import { AboutDialog } from "../about/AboutDialog";
import { DefragWindow } from "../defrag/DefragWindow";
import { ControlPanelWindow } from "../controlpanel/ControlPanelWindow";
import { ExplorerWindow } from "../explorer/ExplorerWindow";
import { WallpaperWindow } from "../controlpanel/WallpaperWindow";
import { NotepadPlusPlusWindow } from "../notepadpp/NotepadPlusPlusWindow";
import { MediaPlayerWindow } from "../mediaplayer/MediaPlayerWindow";
import { PaintWindow } from "../paint/PaintWindow";
import { RecycleBinWindow } from "../recyclebin/RecycleBinWindow";
import { RunWindow } from "../run/RunWindow";
import { TaskManagerWindow } from "../taskmanager/TaskManagerWindow";
import type { WindowState } from "../state/appState";
type Content = Extract<
  WindowState,
  {
    kind:
      | "controlpanel"
      | "wallpaper"
      | "about"
      | "paint"
      | "explorer"
      | "notepadpp"
      | "run"
      | "recyclebin"
      | "mediaplayer"
      | "defrag"
      | "taskmanager";
  }
>;
export function utilityWindow(window: Content) {
  switch (window.kind) {
    case "controlpanel":
      return <ControlPanelWindow windowId={window.id} />;
    case "wallpaper":
      return <WallpaperWindow windowId={window.id} />;
    case "about":
      return <AboutDialog windowId={window.id} />;
    case "paint":
      return <PaintWindow windowId={window.id} />;
    case "explorer":
      return <ExplorerWindow windowId={window.id} location={window.location} />;
    case "notepadpp":
      return (
        <NotepadPlusPlusWindow
          windowId={window.id}
          paths={window.paths}
          activePath={window.activePath}
        />
      );
    case "run":
      return <RunWindow windowId={window.id} />;
    case "recyclebin":
      return <RecycleBinWindow windowId={window.id} />;
    case "mediaplayer":
      return (
        <MediaPlayerWindow
          windowId={window.id}
          file={window.file}
          launches={window.launches}
          stream={window.stream}
        />
      );
    case "defrag":
      return <DefragWindow windowId={window.id} />;
    case "taskmanager":
      return <TaskManagerWindow windowId={window.id} />;
  }
}
