import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/social.css";
import "fuse-ui/results.css";
import "./birds.css";
import { createRoom, validRoomCode } from "fuse-network-fe";
import {
  button,
  createQrScanButton,
  createMainMenu,
  createTopBar,
  el,
} from "fuse-ui";
import {
  GAME,
  app,
  muted,
  brand,
  portal,
  masterSound,
  social,
  store,
  endpoints,
  notice,
  BIRDS_GUIDE,
} from "./site.js";
import { roomFailure, storageKeys } from "./session.js";
import { room } from "./room.js";
function landing(): void {
  const page = el("main", "", "birds-landing"),
    card = el("section", "", "birds-card");
  const title = el("h1", "SMALL BIRDS.\nBIG TROUBLE."),
    intro = el(
      "p",
      "Battle AI birds or play with 2–5 friends. Carve the cliffs, catch supply crates, and be the last bird standing.",
    );
  const create = button("CREATE ROOM", "fui-button-primary"),
    practice = button("Target Practice"),
    join = button("JOIN ROOM"),
    code = el("input");
  code.placeholder = "ROOM CODE";
  code.maxLength = 8;
  code.setAttribute("aria-label", "Room code");
  code.autocomplete = "off";
  const joinForm = el("form", "", "birds-join");
  join.type = "submit";
  joinForm.append(code, join);
  const scan = createQrScanButton({
    valid: validRoomCode,
    onRoom: (found) => {
      code.value = found.code;
      joinForm.requestSubmit();
    },
  });
  if (scan) joinForm.append(scan);
  const message = notice(""),
    back = el("a", "All games", "birds-back");
  back.href = import.meta.env.BASE_URL;
  create.onclick = async () => {
    if (create.disabled) return;
    create.disabled = practice.disabled = join.disabled = code.disabled = true;
    message.textContent = "Creating your room…";
    try {
      const result = await createRoom(endpoints.apiUrl, fetch, GAME);
      store.set(storageKeys.host(result.code), result.token);
      history.pushState(
        null,
        "",
        endpoints.appUrl(`?room=${result.code}${muted ? "&mute" : ""}`),
      );
      room(result.code, false);
    } catch (error) {
      message.textContent = `${roomFailure(error)} Try again.`;
      create.disabled =
        practice.disabled =
        join.disabled =
        code.disabled =
          false;
    }
  };
  practice.onclick = () => {
    if (practice.disabled) return;
    history.pushState(
      null,
      "",
      endpoints.appUrl(`?practice=1${muted ? "&mute" : ""}`),
    );
    room("SOLO PRACTICE", false, true);
  };
  joinForm.onsubmit = (e) => {
    e.preventDefault();
    if (create.disabled) return;
    const value = code.value.trim().toUpperCase();
    if (!validRoomCode(value)) {
      message.textContent = "Enter a valid room code.";
      return;
    }
    history.pushState(
      null,
      "",
      endpoints.appUrl(`?room=${value}${muted ? "&mute" : ""}`),
    );
    room(value, false);
  };
  card.append(
    el("small", "ARTILLERY · FRIENDS · MAYHEM", "birds-eyebrow"),
    title,
    intro,
    create,
    practice,
    joinForm,
    message,
    back,
  );
  const header = el("header", "", "birds-top");
  header.append(portal(), brand(), social.element());
  createTopBar({ element: header, gameId: GAME, sound: masterSound });
  const mainMenu = createMainMenu({
    background: async (host, signal) =>
      (await import("./attract.js")).createAttract(host, signal),
    title: "FUSE BIRDS",
    description: intro.textContent ?? "",
    play: card,
    onSinglePlayer: () => {
      history.pushState(
        null,
        "",
        endpoints.appUrl(`?solo=1${muted ? "&mute" : ""}`),
      );
      room("SOLO", false, false, true);
    },
    extraPlayActions: [practice],
    joinContent: [joinForm, message],
    onPlay: async () => {
      await create.onclick?.call(create, new PointerEvent("click"));
      if (message.textContent?.includes("Try again"))
        throw new Error(message.textContent);
    },
    howToPlay: BIRDS_GUIDE,
  });
  page.append(header, mainMenu.element);
  app.replaceChildren(page);
}
const query = new URLSearchParams(location.search),
  code = query.get("room")?.trim().toUpperCase();
window.addEventListener("popstate", () => location.reload());
if (query.get("practice") === "1") room("SOLO PRACTICE", false, true);
else if (query.get("solo") === "1") room("SOLO", false, false, true);
else if (code && validRoomCode(code)) room(code, query.get("display") === "1");
else landing();
