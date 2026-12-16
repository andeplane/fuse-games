import { Computer } from "@react95/icons/Computer";
import { ComputerFind } from "@react95/icons/ComputerFind";
import { Desktop } from "@react95/icons/Desktop";
import { FolderExe } from "@react95/icons/FolderExe";
import { FolderFile } from "@react95/icons/FolderFile";
import { FolderPrint } from "@react95/icons/FolderPrint";
import { FolderSettings } from "@react95/icons/FolderSettings";
import { HelpBook } from "@react95/icons/HelpBook";
import { Network } from "@react95/icons/Network";
import { RecycleEmpty } from "@react95/icons/RecycleEmpty";
import { RecycleFull } from "@react95/icons/RecycleFull";
import { Shell3225 } from "@react95/icons/Shell3225";
import { Shell3237 } from "@react95/icons/Shell3237";
import { WindowsExplorer } from "@react95/icons/WindowsExplorer";

export const desktopIcons = {
  computer: Computer,
  network: Network,
  recycle: RecycleEmpty,
  explorer: WindowsExplorer,
  find: ComputerFind,
  help: HelpBook,
  // Start > Run...: the window with the hourglass, as the Windows 98 Start menu draws it.
  run: Shell3225,
  shutdown: Computer,
  programs: FolderExe,
  documents: FolderFile,
  recycleFull: RecycleFull,
  desktop: Desktop,
  printers: FolderPrint,
  controlPanelFolder: FolderSettings,
  scheduledTasks: Shell3237,
};
