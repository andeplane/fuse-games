import { CdMusic } from "@react95/icons/CdMusic";
import { FileText } from "@react95/icons/FileText";
import { Folder } from "@react95/icons/Folder";
import { FolderOpen } from "@react95/icons/FolderOpen";
import { Mplayer11 } from "@react95/icons/Mplayer11";
import { Mspaint } from "@react95/icons/Mspaint";
import { Packager } from "@react95/icons/Packager";
import { Shell321 } from "@react95/icons/Shell321";
import { Shell322 } from "@react95/icons/Shell322";
import { Shell323 } from "@react95/icons/Shell323";
import { Shell326 } from "@react95/icons/Shell326";
import { Shell328 } from "@react95/icons/Shell328";
import { fixed } from "./iconVariant";
export const fileIcons = {
  folder: Folder,
  folderOpen: FolderOpen,
  file: FileText,
  image: Mspaint,
  audio: CdMusic,
  floppy: Shell326,
  drive: Shell328,
  zip: fixed(Packager, "32x32_4"),
  textFile: Shell323,
  codeFile: Shell322,
  unknownFile: Shell321,
  video: Mplayer11,
};
