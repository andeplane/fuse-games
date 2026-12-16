import "fuse-ui/social.css";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/game-audio.css";
import "fuse-ui/results.css";
import "./fuseball.css";
import { query } from "./page-services.js";
import { landing } from "./landing.js";
import { room } from "./game-room.js";

if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing(room);
