import "fuse-ui/social.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "@fontsource/oxanium/latin-700.css";
import "@fontsource/oxanium/latin-800.css";
import "@fontsource/barlow/latin-400.css";
import "@fontsource/barlow/latin-600.css";
import "./style.css";
import { memberToken, validRoomCode } from "fuse-network-fe";
import { sessionFor } from "./session.js";
import { link, store, landing } from "./page.js";
import { room } from "./room.js";

let teardown = () => {};
function navigate(query = ""): void {
  history.pushState(null, "", link(query));
  render();
}

function render(): void {
  teardown();
  teardown = () => {};
  const session = sessionFor(
    location.search,
    store,
    validRoomCode,
    memberToken,
  );
  if (session.kind === "landing") landing(navigate);
  else if (session.kind === "invalid")
    landing(
      navigate,
      "Invalid room code. Check your invite or create a new room.",
    );
  else if (session.kind === "solo") teardown = room("SOLO", undefined, false);
  else teardown = room(session.code, session.token, session.role === "display");
}

window.addEventListener("popstate", render);
render();
