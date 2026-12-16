import type { IconComponent } from "./iconVariant";
import { fileIcons } from "./fileIcons";
import { desktopIcons } from "./desktopIcons";
import { settingsIcons } from "./settingsIcons";
import { gameIcons } from "./gameIcons";
import { programIcons } from "./programIcons";

/** Every icon the desktop can show; a name rather than a component so window state stays serializable. */
export type IconName =
  | "computer"
  | "network"
  | "recycle"
  | "folder"
  | "folderOpen"
  | "file"
  | "image"
  | "audio"
  | "explorer"
  | "settings"
  | "find"
  | "help"
  | "run"
  | "shutdown"
  | "programs"
  | "documents"
  | "display"
  | "wallpaper"
  | "system"
  | "keyboard"
  | "assistant"
  | "warning"
  | "info"
  | "games"
  | "gamesFolder"
  | "fusegame"
  | "doom"
  | "wolf3d"
  | "keen"
  | "duke"
  | "minesweeper"
  | "skifree"
  | "micropolis"
  | "solitaire"
  | "paint"
  | "winamp"
  | "floppy"
  | "drive"
  | "zip"
  | "notepadpp"
  | "textFile"
  | "codeFile"
  | "unknownFile"
  | "fusteam"
  | "recycleFull"
  | "mediaplayer"
  | "video"
  | "keys"
  | "sounds"
  | "dialup"
  | "messenger"
  | "defrag"
  | "desktop"
  | "printers"
  | "controlPanelFolder"
  | "dialUp"
  | "scheduledTasks"
  | "trophy"
  | "taskmanager"
  | "napster"
  | "mirc"
  | "dcpp";

const ICONS: Record<IconName, IconComponent> = {
  ...fileIcons,
  ...desktopIcons,
  ...settingsIcons,
  ...gameIcons,
  ...programIcons,
};

export type Win98IconProps = {
  name: IconName;
  size?: 16 | 32;
  className?: string;
};

/** A bitmap icon served by the site: a 64x64 image shown at 32px, and a 32x32 one (`smallSrc`) shown at 16px. */
export type ImageIcon = { kind: "image"; src: string; smallSrc: string };

/** Anything the desktop, Start menu, a title bar or the taskbar can show as an icon. */
export type IconRef = IconName | ImageIcon;

export type AppIconProps = {
  icon: IconRef;
  size?: 16 | 32;
  className?: string;
};

/** Draws an `IconRef`: a named icon from the set, or a bitmap at its native size for the slot. */
export function AppIcon({ icon, size = 16, className }: AppIconProps) {
  if (typeof icon === "string")
    return <Win98Icon name={icon} size={size} className={className} />;
  return (
    <img
      src={size === 32 ? icon.src : icon.smallSrc}
      width={size}
      height={size}
      alt=""
      aria-hidden
      draggable={false}
      data-icon="image"
      className={className}
      style={{ flexShrink: 0 }}
    />
  );
}

export function Win98Icon({ name, size = 16, className }: Win98IconProps) {
  const Icon = ICONS[name];
  return (
    <Icon
      variant={size === 32 ? "32x32_4" : "16x16_4"}
      width={size}
      height={size}
      className={className}
      aria-hidden
      data-icon={name}
    />
  );
}
