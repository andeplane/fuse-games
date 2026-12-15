import { createEndpoints, validRoomCode } from "fuse-network-fe";
import type { PartyCommand, PartySnapshot } from "fuse-network-protocol";
import { createAppPortal, createTopBar, el, button } from "fuse-ui";
import { safeStorage } from "fuse-ui/safe-storage";
import { createBrowserAnalytics } from "fuse-ui/analytics";
import { isEmbeddedPage } from "fuse-ui/embedded";
import { browserTransport, connectParty } from "./client.js";
import { createPartyEntry } from "./entry.js";
import { createPartyLobby } from "./lobby.js";
import { createPartyRound } from "./live.js";
import { createPartyResults } from "./results.js";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "./party.css";
import "./entry.css";
import "./lobby.css";
import "./results.css";

const app = document.getElementById("app")!;
const { search } = location;
const base = new URL(
  location.pathname.endsWith("/party") ? "./" : "../",
  location.href,
).href;
const query = new URLSearchParams(search);
const muted = query.has("mute");
const display = query.get("display") === "1";
const room = (query.get("room") ?? "").trim().toUpperCase();
const host = !display && !room && !query.has("join");
const back = () => location.assign(base + (muted ? "?mute" : ""));
const transport = browserTransport(
  createEndpoints(
    {
      basePath: base + "party/",
      apiOrigin: import.meta.env.VITE_API_ORIGIN,
    },
    location.origin,
  ).apiUrl("/api/party"),
  window,
);
const storage = safeStorage(() => localStorage);
const session = safeStorage(() => sessionStorage);
const key = (code: string) =>
  "fuse.party." + (display ? "display." : "player.") + code;
function previous(code: string) {
  const token = session.getItem(key(code)) ?? storage.getItem(key(code));
  return token && /^[0-9a-f]{64}$/.test(token) ? token : undefined;
}
const analytics = createBrowserAnalytics("fuseos");
analytics.start({ role: "party" });
analytics.track("App Opened", { embedded: isEmbeddedPage(window) });
document.body.classList.add("party-page");
const header = el("header");
header.append(createAppPortal({ document, current: "", search, base }).element);
createTopBar({ element: header, gameId: "fuseos", music: false });
const main = el("main", "", "party-page-main");
const notice = el("aside", "", "party-notice");
notice.setAttribute("role", "alert");
notice.hidden = true;
app.replaceChildren(header, main, notice);
let connection: ReturnType<typeof connectParty> | undefined;
let page:
  { update: (state: PartySnapshot) => void; destroy: () => void } | undefined;
let stage = "";
const send = (command: PartyCommand) => void connection?.send(command);
function alertUser(message: string, retry?: () => void) {
  notice.hidden = !message;
  const action = button(retry ? "Retry" : "Dismiss");
  action.onclick = () => {
    notice.hidden = true;
    retry?.();
  };
  notice.replaceChildren(el("span", message), action);
  if (message && !stage) entry.busy(false);
}
function mount(s: PartySnapshot) {
  if (s.phase === "lobby") return createPartyLobby(main, send);
  if (s.phase !== "playing") return createPartyResults(main, send);
  if (s.assignment) return createPartyRound(main, s, send, base, muted);
  const idle = el(
    "div",
    "This Cup is playing on individual screens.",
    "party-tv-idle",
  );
  const leave = button("Leave");
  leave.onclick = () => send({ type: "leave" });
  idle.append(leave);
  main.replaceChildren(idle);
  return {
    update() {},
    destroy() {
      idle.remove();
    },
  };
}
function render(s: PartySnapshot) {
  const next = s.assignment?.attempt ?? s.phase;
  if (stage !== next) {
    if (!stage) entry.destroy();
    page?.destroy();
    main.replaceChildren();
    stage = next;
    header.hidden = !!s.assignment;
    document.body.classList.toggle("party-live", !!s.assignment);
    page = mount(s);
    window.scrollTo(0, 0);
  }
  page?.update(s);
}
function submit(name: string, code: string) {
  entry.busy(true);
  connection?.cancel();
  const token =
    previous(code) ??
    Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  // A lost reply can leave a seat already occupied. Retry with the same identity.
  if (code) session.setItem(key(code), token);
  let joined = "";
  connection = connectParty(
    transport,
    {
      update(s) {
        if (!joined) {
          joined = s.code;
          storage.setItem(key(joined), token);
          // A browser can allow sessionStorage while blocking persistent writes.
          session.setItem(key(joined), token);
          if (!display)
            storage.setItem(
              "fuse.party.name",
              s.players.find((p) => p.id === s.selfId)!.name,
            );
          const url = new URL("party/", base);
          url.searchParams.set("room", joined);
          if (display) url.searchParams.set("display", "1");
          if (muted) url.searchParams.set("mute", "");
          history.replaceState(null, "", url);
        }
        render(s);
      },
      notice: alertUser,
      left() {
        if (stage === "lobby") {
          storage.removeItem(key(joined));
          session.removeItem(key(joined));
        }
        back();
      },
    },
    token,
    code,
    display,
  );
  send(host ? { type: "create", name } : { type: "join", name, display });
}
const name = storage.getItem("fuse.party.name") ?? "";
const entry = createPartyEntry(main, {
  host,
  code: room,
  display,
  name,
  back,
  submit,
});
if (validRoomCode(room) && (display || previous(room))) submit(name, room);
window.addEventListener("pagehide", () => {
  connection?.cancel();
  page?.destroy();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
