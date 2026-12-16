import { announcementFor } from "../client/arena-announcer.js";
import type { WorldView } from "../engine/view.js";
import { node } from "./dom.js";

type Message = ReturnType<typeof announcementFor>;
type Audience = {
  id: string;
  touchInput: boolean;
  visible: boolean;
  manages: boolean;
};
export function createAnnouncementPanel(app: HTMLElement) {
  const announcer = node("div", "", "online-announce");
  announcer.hidden = true;
  const announceSmall = node("span", "", "announce-small"),
    announceBig = node("strong"),
    announceRows = node("div", "", "announce-rows"),
    announceHint = node("p", "", "announce-hint"),
    announceAction = node("button", "PLAY AGAIN", "announce-action");
  announceAction.hidden = true;
  announceBig.setAttribute("aria-live", "polite");
  announceBig.setAttribute("aria-atomic", "true");
  announcer.append(
    announceSmall,
    announceBig,
    announceRows,
    announceHint,
    announceAction,
  );
  let lastAnnouncement = "";
  function paintMessage(announcement: Message, manages: boolean) {
    switch (announcement.kind) {
      case "countdown":
        announceSmall.textContent = `ROUND ${announcement.round}`;
        announceBig.textContent = announcement.count;
        announceHint.textContent = announcement.hint;
        return;
      case "overtime":
        announceSmall.textContent = "";
        announceBig.textContent = announcement.text;
        return;
      case "round":
        announceSmall.textContent = announcement.last
          ? `FINAL ROUND · ROUND ${announcement.round}`
          : `ROUND ${announcement.round}`;
        announceBig.textContent = announcement.title;
        for (const line of announcement.placements)
          announceRows.append(node("span", line));
        announceHint.textContent = announcement.next;
        return;
      case "final":
        announceSmall.textContent = announcement.subtitle;
        announceBig.textContent = announcement.title;
        announceAction.hidden =
          !manages || announcement.subtitle !== "MATCH COMPLETE";
    }
  }
  function showAnnouncement(
    state: WorldView,
    { id, touchInput, visible, manages }: Audience,
  ) {
    const announcement = announcementFor(state, id, touchInput);
    const key = JSON.stringify(announcement) + visible + manages;
    if (key === lastAnnouncement) return;
    lastAnnouncement = key;
    announcer.hidden = !visible || announcement.kind === "hidden";
    announcer.className = "online-announce";
    if (announcement.kind !== "hidden")
      announcer.classList.add(announcement.kind);
    app.classList.toggle("announcing", !announcer.hidden);
    announceRows.replaceChildren();
    announceHint.textContent = "";
    announceAction.hidden = true;
    paintMessage(announcement, manages);
  }
  return { announcer, announceAction, showAnnouncement };
}
