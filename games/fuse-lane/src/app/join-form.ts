import { requestedRoomSlot } from "fuse-ui";
import { button, createNameEntry, el } from "fuse-ui";
import { seatName } from "../game/index.js";
import { nextFace, storedFace } from "./online-menu.js";
import type { GameRoom } from "./online-session.js";
import { store, names, art, social } from "./page-services.js";

export function createJoinForm(game: GameRoom) {
  // Your face and name, then JOIN.
  let face = storedFace(store, names.avatar);
  const faceButton = button("", "fl-person-face");
  const drawFace = () => {
    faceButton.replaceChildren(art.element(`avatar-${face}-portrait`, 44));
    faceButton.setAttribute("aria-label", "Change your character");
  };
  faceButton.type = "button";
  faceButton.onclick = () => {
    face = nextFace(face);
    store.setItem(names.avatar, face);
    drawFace();
  };
  drawFace();
  const join = (name: string, slot?: number) =>
    game.network.runtime.command({
      type: "join",
      slot,
      name,
      avatarId: face,
    });
  const nameEntry = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    buttonText: "JOIN",
    placeholder: "Your name",
    onSubmit: (name) => {
      store.setItem(names.name, name);
      join(name, requestedRoomSlot(nameEntry.form));
    },
  });
  nameEntry.input.before(faceButton);
  const joinCard = el("section", "", "fl-sheet fl-join-card");
  joinCard.append(
    el("h2", "JOIN THE GAME", "fl-menu-title"),
    el("p", "Tap the face to pick your character.", "fl-hint"),
    nameEntry.form,
  );
  return { joinCard, nameEntry, submit: join };
}
