import { setupName } from "./rider-identity.js";
import type { RiderApp } from "./rider-app.js";
import {
  createAvatarPicker,
  createAvatarPortrait,
} from "../client/avatar-heads.js";
import {
  createColorPicker,
  riderColorIndex,
  type RiderColorId,
} from "../client/rider-colors.js";
import { createAvatarDialog } from "./dialogs/avatar.js";
import {
  createColorDialog,
  type ColorDialogOptions,
} from "./dialogs/rider-color.js";
import type { AvatarId } from "../engine/avatar-id.js";
import { storage } from "./rider-services.js";

export function setupRiderProfile(riderApp: RiderApp) {
  const avatarDialog = createAvatarDialog(riderApp.lobby.dialogs, {
    storage,
    picker: createAvatarPicker,
    // What this rider already wears is never "taken": an AI rider shares `robot` with a human that had it first, and
    // marking your own head as someone else's would disable the option you are standing on.
    wornBy: (avatarId) => {
      if (
        riderApp.session.snapshot?.players.find(
          (p) => p.id === riderApp.session.id,
        )?.avatarId === avatarId
      )
        return undefined;
      const owner = riderApp.session.snapshot?.players.find(
        (p) => p.id !== riderApp.session.id && p.avatarId === avatarId,
      );
      return owner && { name: owner.name, color: owner.color };
    },
    // Seated, the fold is what decides, and the frame loop syncs the form to its answer; syncing optimistically here
    // too would show the pick, then the old head for a frame, then the pick again. Unseated there is no fold to ask.
    chosen: (chosen) => {
      if (riderApp.session.joined)
        riderApp.network.runtime.command({ type: "avatar", avatarId: chosen });
      else riderApp.entry.joinForm.picker.sync(chosen);
    },
  });

  riderApp.lobby.avatarButton.onclick = avatarDialog.open;
  const colorDialog = createColorDialog(riderApp.lobby.dialogs, {
    storage,
    picker: createColorPicker as ColorDialogOptions["picker"],
    portrait: (avatarId) => createAvatarPortrait(avatarId as AvatarId),
    wornBy: (color) => {
      if (
        riderApp.session.snapshot?.players.find(
          (p) => p.id === riderApp.session.id,
        )?.color === color
      )
        return undefined;
      const owner = riderApp.session.snapshot?.players.find(
        (p) => p.id !== riderApp.session.id && p.color === color,
      );
      return owner && { name: owner.name, avatarId: owner.avatarId };
    },
    chosen: (chosen) => {
      if (riderApp.session.joined)
        riderApp.network.runtime.command({
          type: "color",
          colorIndex: riderColorIndex(chosen),
        });
      else riderApp.entry.joinForm.colors.sync(chosen as RiderColorId);
    },
  });

  riderApp.lobby.colorButton.onclick = colorDialog.open;
  const nameDialog = setupName(riderApp);
  return { avatarDialog, colorDialog, nameDialog };
}
