import { createNotice } from "fuse-ui";
import { fuseLaneGame } from "../game/index.js";
import type { GameRoom } from "./online-session.js";
import { endpoints } from "./page-services.js";
import { header } from "./page-header.js";

export function createRoomNotice(game: GameRoom) {
  // The room's line is at the room's foot. A match fills the screen and the bar is away, so there the same words
  // are a small line under the town's own bar, and only while they say something other than the plain connected
  // line (a lagging player or a wait for one still shows). `say` writes both, and once the room is over nothing
  // later replaces that.
  const status = createNotice({ className: "fl-room-status" }),
    live = createNotice({ className: "fl-status" });
  let over = false;
  const say = (words: string, tone: "info" | "error", last = false) => {
    if (over) return;
    over = last;
    status.show(words, tone);
    live.show(words, tone);
    live.element.classList.toggle(
      "quiet",
      tone === "info" && words === fuseLaneGame.text.connected,
    );
  };
  const leave = () => {
    game.network.runtime.stop();
    location.href = endpoints.appUrl();
  };
  const top = header();
  return { status, leave, live, top, say };
}
