import { createEndpoints, validRoomCode } from "fuse-network-fe";
import type { PartyCommand, PartySnapshot } from "fuse-network-protocol";
import { partyIdentity } from "./identity.js";
import { browserTransport, connectParty } from "./client.js";
import { createPartyEntry } from "./entry.js";
import { mountStage } from "./stage.js";
import { createPartyShell } from "./shell.js";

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
const identity = partyIdentity(display);
const { header, main, showNotice } = createPartyShell(app, { search, base });
let connection: ReturnType<typeof connectParty> | undefined;
let page:
  { update: (state: PartySnapshot) => void; destroy: () => void } | undefined;
let stage = "";
const send = (command: PartyCommand) => void connection?.send(command);
function alertUser(message: string, retry?: () => void) {
  showNotice(message, retry);
  if (message && !stage) entry.busy(false);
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
    page = mountStage(s, { main, send, base, muted });
    window.scrollTo(0, 0);
  }
  page?.update(s);
}
function submit(name: string, code: string) {
  entry.busy(true);
  connection?.cancel();
  const token = identity.prepare(code);
  let joined = "";
  connection = connectParty(
    transport,
    {
      update(s) {
        if (!joined) {
          joined = s.code;
          identity.remember(s, token);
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
        if (stage === "lobby") identity.forget(joined);
        back();
      },
    },
    token,
    code,
    display,
  );
  send(host ? { type: "create", name } : { type: "join", name, display });
}
const name = identity.playerName();
const entry = createPartyEntry(main, {
  host,
  code: room,
  display,
  name,
  back,
  submit,
});
if (validRoomCode(room) && (display || identity.previous(room)))
  submit(name, room);
window.addEventListener("pagehide", () => {
  connection?.cancel();
  page?.destroy();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
