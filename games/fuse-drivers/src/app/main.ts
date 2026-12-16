import "fuse-ui/game-audio.css";
import "fuse-ui/social.css";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "./fuseDrivers.css";
import "./race-results.css";
import { assignment, query } from "./page-services.js";
import { landing } from "./landing.js";
import { room } from "./driving-room.js";

if (assignment) room(false);
else if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing(room);
