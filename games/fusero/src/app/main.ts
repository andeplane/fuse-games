import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/social.css";
import "fuse-ui/results.css";
import "./style.css";
import { createLandingCard, enterSolo, el } from "fuse-ui";
import { createRoom, validRoomCode } from "fuse-network-fe";
import {
  GAME,
  app,
  store,
  names,
  endpoints,
  url,
  header,
  attract,
  GOAL,
  TOUCH,
  controlHints,
} from "./app-shell.js";
import { room } from "./start-room.js";

function landing() {
  const card = createLandingCard({
    title: "FUSERO",
    howToPlay: () => ({
      goal: GOAL,
      controls: controlHints(),
      touchControls: TOUCH,
    }),
    tagline:
      "Dig in. Rope out. Blow the cave apart. Real-time worm warfare for up to five friends.",
    background: attract,
    soloText: "PLAY SOLO VS BOTS",
    onSolo: () => {
      enterSolo(window, url("?solo=1"), () => room(true));
    },
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME);
      store.setItem(names.host(room.code), room.token);
      location.href = url(`?room=${room.code}`);
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = url(`?room=${code}`);
    },
  });
  const shared = el("label", "", "liero-shared"),
    toggle = el("input");
  toggle.type = "checkbox";
  toggle.checked = store.getItem(names.shared) === "1";
  toggle.onchange = () =>
    store.setItem(names.shared, toggle.checked ? "1" : "0");
  shared.append(toggle, el("span", "Shared TV + phone controllers"));
  card.create.after(shared);
  app.replaceChildren(header(), card.element);
}

const query = new URLSearchParams(location.search);
if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing();
