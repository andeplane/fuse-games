import { createNotice, el } from "fuse-ui";
import { trainIcon } from "../render/illustrations.js";

import { make } from "./page-services.js";

export function createRoomStatus() {
  const icons = [0, 1, 2, 3, 4].map((slot) =>
    (trainIcon(make, slot) as HTMLCanvasElement).toDataURL(),
  );
  const icon = (slot: number) => {
    const image = el("img", "", "ff-icon") as HTMLImageElement;
    image.src = icons[slot] ?? icons[0]!;
    image.alt = "";
    return image;
  };

  // ---- the page ----
  // How the room is doing sits at the lobby's foot, and beside the menu while a match is on the screen (a link that
  // is retrying or a driver who lags is said there, as it always was); what went wrong is said above the room.
  const status = createNotice({ className: "ff-status" }),
    live = createNotice({ className: "ff-live" }),
    problem = createNotice({ className: "ff-alert" });
  const say = (text: string, tone: "info" | "error") => {
    if (tone === "error") {
      status.clear();
      live.clear();
      problem.show(text, "error");
    } else {
      problem.clear();
      status.show(text, "info");
      live.show(text, "info");
    }
  };
  return { live, problem, status, icon, say };
}
