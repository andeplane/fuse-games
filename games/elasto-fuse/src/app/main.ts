import "fuse-ui/social.css";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/game-audio.css";
import "fuse-ui/results.css";
import "./elasto-fuse.css";
import { startRoom } from "./room.js";
import { createPage } from "./page.js";
import { setupHome } from "./home.js";
/**
 * The Elasto Fuse page's glue: it reads the query, builds the screens from fuse-ui components, wires the runtime to
 * the transport, draws every animation frame and turns keys, touches and gamepads into held control bits. The
 * decisions live in the presenter, the renderer and the engine; nothing here changes the race.
 */

const services = createPage();
const { createLevelPicker, leaderboards, landing } = setupHome(services, room);
const page = {
  ...services,
  createLevelPicker,
  get query() {
    return services.query;
  },
};
export type ElastoPage = typeof page;
function room(solo: boolean) {
  startRoom(page, solo);
}

if (services.assignment) room(false);
else if (services.query.has("leaderboards")) leaderboards();
else if (services.query.get("solo") === "1") room(true);
else if (services.query.has("room")) room(false);
else landing();
