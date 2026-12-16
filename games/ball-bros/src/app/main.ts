import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/social.css";
import "fuse-ui/results.css";
import "./style.css";
import { mountMatchPage } from "./match-page.js";
import { createPlayerServices } from "./player-services.js";
import { createPageAudio } from "./page-audio.js";
import { createTopBar } from "fuse-ui";
import {
  createPartyGame,
  partyGameSession,
  partyRoomSession,
} from "fuse-ui/party-game";
import { createRoom, memberToken } from "fuse-network-fe";
import { landing } from "./landing.js";
import { session } from "./session.js";
import { installLifecycle } from "./lifecycle.js";

const root = document.querySelector<HTMLElement>("#app")!;
const services = createPlayerServices();
const { social, endpoints, store, playerStore } = services;
const playback = createPageAudio(store);
const { muted, sound } = playback;
const link = (query = "") =>
  endpoints.appUrl(`${query}${muted ? (query ? "&mute" : "?mute") : ""}`);
const navigate = (query = "") => {
  history.pushState(null, "", link(query));
  render();
};
let destroy = () => {};
let generation = 0;
function headerFor({
  party,
  radio,
}: {
  party: ReturnType<typeof createPartyGame>;
  radio: ReturnType<typeof playback.currentRadio>;
}) {
  const attachHeader = (
    top: HTMLElement,
    onOpenChange?: (open: boolean) => void,
  ) => {
    if (!party) top.append(social.element());
    const brand =
      ([...top.children].find((node) => node.tagName === "A") as
        HTMLElement | undefined) ??
      top.querySelector<HTMLElement>(".fui-top-bar-brand");
    if (brand) brand.textContent = "BALL BROS";
    createTopBar({
      ...(onOpenChange ? { onOpenChange } : {}),
      music: false,
      radioControls: radio.element,
      playerOptions: () => radio.volumeControl,
      element: top,
      brand: brand ?? undefined,
      gameId: "ball-bros",
      sound,
    });
  };
  return attachHeader;
}
function showLanding({
  mounted,
  unavailableRoom,
  invalid,
  attachHeader,
}: {
  mounted: number;
  unavailableRoom: string | undefined;
  invalid: boolean;
  attachHeader: ReturnType<typeof headerFor>;
}) {
  const screen = landing(root, {
    base: import.meta.env.BASE_URL,
    search: location.search,
    store: playerStore,
    create: () => createRoom(endpoints.apiUrl, fetch, "ball-bros"),
    navigate,
    active: () => generation === mounted,
    unavailableRoom,
  });
  destroy = screen.menu.dispose;
  const top = root.querySelector<HTMLElement>("header");
  if (top) attachHeader(top);
  if (invalid)
    screen.error.textContent =
      "Invalid room code. Check your invite or create a new room.";
}
function openSession(assignment: ReturnType<typeof partyGameSession>) {
  return assignment
    ? {
        ...partyRoomSession(assignment),
        display: assignment.display,
        shared: assignment.shared,
      }
    : session(location.search, store, memberToken);
}
function render(unavailableRoom?: string) {
  const mounted = ++generation;
  destroy();
  const assignment = partyGameSession("ball-bros");
  if (
    !assignment &&
    new URLSearchParams(location.search).get("party") === "1"
  ) {
    root.textContent = "Open this round from your party.";
    return;
  }
  const party = createPartyGame(assignment);
  playback.reset();
  const mode = openSession(assignment);
  const radio = playback.currentRadio(
    mode.kind !== "room" || !mode.shared || mode.display,
  );
  root.replaceChildren();
  root.className = "";
  delete root.dataset.phase;
  const attachHeader = headerFor({ party, radio });
  if (mode.kind === "landing" || mode.kind === "invalid") {
    showLanding({
      mounted,
      unavailableRoom,
      invalid: mode.kind === "invalid",
      attachHeader,
    });
  } else {
    const online = mode.kind === "room" ? mode : undefined;
    destroy = mountMatchPage(root, {
      online,
      assignment,
      party,
      services,
      attachHeader,
      playback,
      radio,
      link,
      home: () => navigate(),
      retry: render,
      roomUnavailable(code) {
        if (generation !== mounted) return;
        if (party) return party.error("The Ball Bros room is unavailable.");
        window.history.replaceState(null, "", link());
        render(code);
      },
    });
  }
}
window.addEventListener("popstate", () => render());
for (const type of ["pointerdown", "pointerup", "touchend", "keydown", "click"])
  document.addEventListener(type, () => playback.unlock(), {
    passive: true,
  });
installLifecycle(window, {
  dispose: () => {
    generation++;
    destroy();
    destroy = () => {};
    playback.dispose();
  },
  restore: render,
});
render();
