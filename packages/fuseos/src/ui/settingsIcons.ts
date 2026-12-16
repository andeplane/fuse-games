import { Computer } from "@react95/icons/Computer";
import { CurvesAndColors100 } from "@react95/icons/CurvesAndColors100";
import { Desk100 } from "@react95/icons/Desk100";
import { Dialmon200 } from "@react95/icons/Dialmon200";
import { InfoBubble } from "@react95/icons/InfoBubble";
import { KeyboardMouse } from "@react95/icons/KeyboardMouse";
import { Keys } from "@react95/icons/Keys";
import { Mmsys110 } from "@react95/icons/Mmsys110";
import { Settings } from "@react95/icons/Settings";
import { Shell3234 } from "@react95/icons/Shell3234";
import { Taskman100 } from "@react95/icons/Taskman100";
import { User } from "@react95/icons/User";
import { Warning } from "@react95/icons/Warning";
import { fixed } from "./iconVariant";
export const settingsIcons = {
  display: Desk100,
  wallpaper: CurvesAndColors100,
  system: Computer,
  keyboard: fixed(KeyboardMouse, "32x32_4"),
  assistant: User,
  warning: fixed(Warning, "32x32_4"),
  info: fixed(InfoBubble, "32x32_4"),
  keys: fixed(Keys, "32x32_4"),
  sounds: Mmsys110,
  dialup: fixed(Dialmon200, "32x32_4"),
  taskmanager: fixed(Taskman100, "32x32_4"),
  settings: Settings,
  dialUp: Shell3234,
};
