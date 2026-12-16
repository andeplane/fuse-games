import type { RiderApp } from "./rider-app.js";
import { requestedRoomSlot, createRoomAppearance } from "fuse-ui";
import { createJoinForm } from "./join-form.js";
import { storage, restoreAccountName } from "./rider-services.js";
import { seatRiderName, MAX_LOGGED_NAME_UNITS } from "../engine/rider-name.js";
import { createNameEntry } from "fuse-ui";
import { createNameDialog } from "./dialogs/rider-name.js";
import { accountUsername } from "./account.js";

export function setupName(riderApp: RiderApp) {
  const nameDialog = createNameDialog(riderApp.lobby.dialogs, {
    current: () =>
      riderApp.session.snapshot?.players.find(
        (p) => p.id === riderApp.session.id,
      )?.name ?? "",
    fixed: () =>
      riderApp.page.localPlayers ? undefined : (accountUsername() ?? undefined),
    // A rename is the ordinary join command sent again with a different name: the runtime turns it into a `JOIN` over
    // the seat this rider already holds, and says why when it will not (ready, or the round has started). What this
    // browser remembers is what the room accepted rather than what was asked for — the frame loop writes it once the
    // fold has answered, which is the bargain the colour already keeps.
    chosen: (chosen) => {
      riderApp.network.runtime.command({ type: "join", name: chosen });
    },
    entry: ({ initial, onSubmit, document: doc }) =>
      createNameEntry({
        normalize: (raw) => seatRiderName(raw) ?? "",
        maxLength: MAX_LOGGED_NAME_UNITS,
        initial,
        buttonText: "SAVE",
        missingText: "Enter a name",
        onSubmit,
        document: doc,
        classes: { root: "fui-name-entry room-rename" },
      }),
  });

  riderApp.lobby.nameButton.onclick = nameDialog.open;

  return nameDialog;
}

export function setupJoinForm(riderApp: RiderApp) {
  const joinForm = createJoinForm(
    storage,
    (playerName, avatarId, colorIndex) => {
      // The seat comes from the room's generic join, which carries no colour; the colour the rider asked for follows
      // as its own entry the moment the room seats it (`wantedColor` below). Asking for one it cannot have is safe:
      // the fold refuses it and the rider keeps the free colour the join gave it.
      // Only held for a join the runtime accepted. A refused one (room full, still loading) leaves nothing behind to
      // recolour a seat this device might take minutes later for another reason.
      const sent = riderApp.network.runtime.command({
        type: "join",
        slot: requestedRoomSlot(joinForm.element),
        name: playerName,
        avatarId,
      });
      riderApp.session.wantedColor = sent ? colorIndex : undefined;
      return sent;
    },
    accountUsername(),
    // Solo is one rider and five AI on this device: there is no room to watch.
    riderApp.page.solo
      ? undefined
      : (playerName) =>
          riderApp.network.runtime.command({
            type: "spectate",
            name: playerName,
          }),
  );
  const appearance = createRoomAppearance(
    [
      joinForm.picker.summary!,
      joinForm.picker.element,
      joinForm.colors.summary!,
      joinForm.colors.element,
    ],
    document,
  );

  joinForm.element.append(appearance);

  joinForm.submitButton.textContent = "Join";
  // Signed in on this browser but never opened MY GAMES here (an invite link on a new phone): learn the username while the form is still up.
  if (!riderApp.page.party && !riderApp.page.solo)
    restoreAccountName((username) => {
      if (!riderApp.session.joined) joinForm.useAccountName(username);
    });
  return joinForm;
}
