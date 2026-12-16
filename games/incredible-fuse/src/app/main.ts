import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "fuse-ui/social.css";
import "./incredibleFuse.css";
import { landing, query } from "./workshop-page.js";
import { workshop } from "./workshop.js";

if (query.has("room") || query.get("solo") === "1") workshop();
else landing(workshop);
