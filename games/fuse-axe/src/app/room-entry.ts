import { seatName } from "../online/names.js";
import {
  endpoints,
  social,
  store,
  names,
  withFlags,
  storedHero,
} from "./page-services.js";
import type { RoomPage } from "./room-page.js";
import { requestedRoomSlot, createNameEntry, el } from "fuse-ui";

export function createEntry(page: RoomPage) {
  // Until the first frame nothing of the room shows, so a room that turns out not to exist never offers its controls.
  const connecting = el("p", "Connecting to the room…", "fa-connecting"),
    closed = el("section", "", "fa-panel fa-closed"),
    closedBack = el("a", "BACK TO FUSE AXE", "fui-button-primary");
  closedBack.href = withFlags(endpoints.appUrl());
  closed.append(
    el("h2", "ROOM CLOSED", "fui-lobby-title"),
    el(
      "p",
      "This room has ended, or it never existed. Start a new one, or play solo.",
    ),
    closedBack,
  );
  // The name form stands above every screen: a newcomer mid-run picks a name and plays from the next run.
  const nameEntry = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    buttonText: "JOIN",
    onSubmit: (name) => {
      store.setItem(names.name, name);
      page.runtime.command({
        type: "join",
        slot: requestedRoomSlot(nameEntry.form),
        name,
        avatarId: storedHero(),
      });
    },
  });

  return { closed, nameEntry, connecting };
}
