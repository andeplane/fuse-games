import { createNameEntry, requestedRoomSlot } from "fuse-ui";
import { seatName } from "../online/index.js";
import {
  FRESH_STEER,
  readSoloSlot,
  writeSoloSlot,
  type SoloSteer,
} from "./solo-seat.js";
import type { GameRoom } from "./room.js";
import { social, store, names } from "./page-services.js";

export function createRoomAdmission(game: GameRoom) {
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  /**
   * Solo: the role this device chose last, and whether the page is still opening the room on the lobby. A slot the
   * player actually asks for is remembered; the one the page restores for them is not a fresh choice and is not.
   */
  const soloSteer: SoloSteer = FRESH_STEER;
  const soloSlot =
    game.access.solo && !game.access.lesson ? readSoloSlot(store) : undefined;
  const chooseSolo = (slot: number | undefined): void => {
    if (game.access.solo && !game.access.lesson && slot !== undefined)
      writeSoloSlot(store, slot);
  };
  const nameEntry = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    buttonText: "JOIN",
    onSubmit: (name) => {
      store.setItem(names.name, name);
      const slot = requestedRoomSlot(nameEntry.form);
      chooseSolo(slot);
      // A seated player tapping an open slot moves there; anyone else takes it by joining.
      if (game.match.model?.seated && slot !== undefined)
        game.network.runtime.seat(slot);
      else
        game.network.runtime.command({
          type: "join",
          name,
          ...(slot === undefined ? {} : { slot }),
        });
      closeAdmission(nameEntry.form);
    },
    secondary: {
      text: "WATCH",
      title: "Watch without a seat",
      onSubmit: (name) => {
        store.setItem(names.name, name);
        game.network.runtime.command({ type: "spectate", name });
        closeAdmission(nameEntry.form);
      },
    },
  });
  game.lobby.takeSeat.onclick = () => {
    const name = seatName(nameEntry.input.value) ?? remembered;
    if (name) game.network.runtime.command({ type: "join", name });
  };
  return { nameEntry, chooseSolo, remembered, soloSteer, soloSlot };
}

/** The slot admission dialog the shared layout parks the form in; a command answered, it has done its job. */
function closeAdmission(form: HTMLElement): void {
  const dialog = form.closest("dialog");
  if (dialog instanceof HTMLDialogElement && dialog.open) dialog.close();
}
