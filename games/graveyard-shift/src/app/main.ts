import { enterSolo } from "fuse-ui";
import "fuse-ui/social.css";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "./style.css";
import { createRoom, validRoomCode } from "fuse-network-fe";
import { button, createLandingCard, el } from "fuse-ui";
import { createPage } from "./page.js";
import { room } from "./room.js";

const page = createPage();
const {
  app,
  audio,
  query,
  canvas,
  header,
  HOW_TO_PLAY,
  endpoints,
  GAME,
  store,
  names,
  navigate,
  url,
  handbook,
} = page;
document.addEventListener("pointerdown", () => audio.resume());
document.addEventListener("keydown", () => audio.resume());
if (!query.has("room") && query.get("solo") !== "1") landing();
else room(page);
function landing() {
  app.append(header());
  const hero = el("main", "", "landing"),
    art = el("section", "", "hero"),
    c = canvas();
  const title = el("div", "", "hero-title");
  title.append(
    el("p", "ST. HOLLOW CEMETERY • MIDNIGHT", "eyebrow"),
    el("h1", "GRAVEYARD\nSHIFT"),
    el(
      "p",
      "The dead are restless.\nYour night just got interesting.",
      "tagline",
    ),
  );
  art.append(c, title);
  title.remove();
  hero.classList.add("fui-menu-stage");
  art.classList.add("fui-menu-scene");
  const card = createLandingCard({
    howToPlay: HOW_TO_PLAY,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "GRAVEYARD SHIFT",
    tagline:
      "Catch ghosts. Fill your tank. Reach a shrine before a rival blows your haul loose.",
    soloText: "START SOLO SHIFT",
    async onCreate() {
      const r = await createRoom(endpoints.apiUrl, fetch, GAME);
      store.setItem(names.host(r.code), r.token);
      navigate(`?room=${r.code}`);
    },
    onSolo: () =>
      enterSolo(window, url("?solo=1"), () => {
        app.replaceChildren();
        room(page);
      }),
    valid: validRoomCode,
    onJoin: (code) => navigate(`?room=${code}`),
  });
  const guide = button("FIELD GUIDE", "guide");
  guide.onclick = handbook;
  card.menu.help.append(
    guide,
    el("p", "2–5 HUNTERS • SOLO + BOTS • 90 SECONDS", "meta"),
  );
  hero.append(art, card.element);
  app.append(hero);
}
