import {
  partyGameSession,
  createPartyGame,
  partyRoomSession,
} from "fuse-ui/party-game";
import "fuse-ui/social.css";
import { uuid } from "fuse-netcode";
import { GAME_ID } from "../shared/game-id.js";
import { setupLocalPlayers } from "./local-gamepads.js";
import "./local-gamepads.css";
import "./mobile-play-layout.css";
import "./arcade-pads.css";
import { showLanding } from "./landing.js";
import {
  type RoomRoute,
  onlineRoute,
  hostTokenKey,
  LAST_ROOM_KEY,
} from "./landing-route.js";
import "fuse-ui/results.css";
import "./online.css";
import "./top-menu.css";
import {
  read,
  storage,
  sharedAudio,
  setRadioToggle,
  createPlayerAccountPanel,
  createPlayerFriendsPanel,
  save,
} from "./rider-services.js";
import { RiderApp } from "./rider-app.js";

const secret = () => uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
export interface RiderPage {
  app: HTMLElement;
  url: URL;
  assignment: ReturnType<typeof partyGameSession>;
  party: ReturnType<typeof createPartyGame>;
  role: RoomRoute["role"];
  solo: boolean;
  displayOnly: boolean;
  code: string;
  token: string;
  forgetHostToken: () => void;
  localPlayers: Awaited<ReturnType<typeof setupLocalPlayers>> | undefined;
}
export async function startOnline(): Promise<void> {
  const app = document.querySelector<HTMLElement>("#app")!;

  app.className = "online-app";

  const url = new URL(location.href);
  // Before a room exists the page is the landing page (landing.ts); a room code, a solo run or a TV display is a room.
  const assignment = partyGameSession(GAME_ID);

  if (!assignment && url.searchParams.get("party") === "1") {
    app.textContent = "Open this round from your party.";
    return;
  }

  const party = createPartyGame(assignment);

  const route = pageRoute(assignment, url);
  if (route.kind === "landing") {
    showLanding({
      app,
      storage,
      audio: sharedAudio(),
      setRadioToggle,
      accountPanel: createPlayerAccountPanel,
      friendsPanel: createPlayerFriendsPanel,
      startRoom: () => void startOnline(),
    });
    return;
  }

  if (route.kind === "invalid") {
    app.textContent = "Invalid room code";
    return;
  }

  const { code, solo, displayOnly, role } = route;

  const localPlayers =
    solo && new URLSearchParams(location.search).get("local") === "1"
      ? await setupLocalPlayers(app)
      : undefined;

  const token = assignment?.token ?? roomToken(route);

  const forgetHostToken = () => storage.removeItem(hostTokenKey(code));

  if (!party && !solo && !displayOnly) save(LAST_ROOM_KEY, code);
  new RiderApp({
    assignment,
    party,
    role,
    solo,
    url,
    code,
    app,
    localPlayers,
    displayOnly,
    token,
    forgetHostToken,
  });
}

function peerToken(code: string) {
  const key = `fuse-peer-${code}`;
  const token = read(key) || secret();
  save(key, token);
  return token;
}

function roomToken({ solo, displayOnly, hostToken, code }: RoomRoute) {
  if (solo) return "";
  if (displayOnly) return secret();
  return hostToken || peerToken(code);
}

function pageRoute(assignment: RiderPage["assignment"], url: URL) {
  return assignment
    ? {
        ...partyRoomSession(assignment),
        solo: false,
        displayOnly: assignment.display,
        hostToken: null,
      }
    : onlineRoute(url.search, (code) => read(hostTokenKey(code)));
}
