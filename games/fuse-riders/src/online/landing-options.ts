import { createDialog } from "fuse-ui";
import { POWERUP_GUIDE } from "../client/powerup-guide.js";
import { createPowerupGuide } from "../client/powerup-guide-view.js";
import type { SafeStorage } from "../client/safe-storage.js";
import { selectedTheme } from "../client/theme-choice.js";
import {
  loadRoomSettings,
  parseRoomSettings,
  SETTINGS_KEY,
} from "../engine/room-settings.js";
import { FUSE_DIALOG_CLASSES } from "./dialogs/shell.js";
import { node } from "./dom.js";
import { track } from "./analytics.js";
import { PICKUP_LABELS } from "./pickup-labels.js";
import { showRoomSettings } from "./room-settings-menu.js";

export function landingGuide() {
  const guide = node("section", "", "landing-guide"),
    guideTitle = node("h2", "POWER-UPS", "landing-section-label");
  guideTitle.id = "landing-guide-title";
  guide.setAttribute("aria-labelledby", guideTitle.id);
  guide.append(
    guideTitle,
    createPowerupGuide(POWERUP_GUIDE, {
      className: "landing-powerups",
      themeId: selectedTheme().id,
      offByDefaultNote: "(off by default, enable in room settings)",
    }).element,
  );
  return guide;
}

export function landingSettings(storage: SafeStorage) {
  // Settings before a game exists (#168): the same room settings CREATE ROOM and PLAY SOLO read from storage. The screen layout
  // stays disabled here because the radio buttons below choose it for the room being created.
  const { dialog: landingDialog, body: landingBody } = createDialog({
    title: "Room settings",
    label: "Room settings",
    classes: FUSE_DIALOG_CLASSES,
  });
  // `solo:true` disables the screen-layout fieldset, which is what keeps CREATE ROOM's own `settings.mode=selectedMode` from fighting
  // this dialog over the same stored key: the page's radios remain the only writer of `mode`.
  const openRoomSettings = () => {
    showRoomSettings(
      landingBody,
      loadRoomSettings(storage),
      true,
      PICKUP_LABELS,
      (draft) => {
        if (!parseRoomSettings(draft)) return false; // no room authority behind this save: a draft the loader would reject later must never reach storage, or every setting resets on the next load
        storage.setItem(SETTINGS_KEY, JSON.stringify(draft));
        track("Settings Changed", {
          mode: draft.mode,
          match: draft.match,
          matchLength: draft.length,
          bombChargeTicks: draft.bombChargeTicks,
          chainReaction: draft.chainReaction,
          aimBounce: draft.aimBounce,
          map: draft.map,
          powerupTypes: Object.values(draft.weights).filter(
            (weight) => weight > 0,
          ).length,
        });
        return true;
      },
    );
    landingDialog.showModal();
  };
  return { landingDialog, openRoomSettings };
}
