import { createNotice } from "fuse-ui";

export function createRoomStatus() {
  // The room's state is one line: at the lobby's foot while the room waits, beside the menu while a race is on.
  // What went wrong is said apart from it, above the room, so a failure is never a quiet line at the foot.
  const status = createNotice({ className: "fd-status" }),
    live = createNotice({ className: "fd-live" }),
    problem = createNotice({ className: "fd-alert" });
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
  return { problem, live, status, say };
}
