import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/social.css";
import "fuse-ui/results.css";
import { createTopBar } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { createPlayMetrics, startGameAnalytics } from "fuse-ui/play-metrics";
import {
  createPartyGame,
  partyGameSession,
  partyRoomSession,
} from "fuse-ui/party-game";
import { partyResult, partySettings } from "./party.js";
import "./style.css";
import QRCode from "qrcode";
import {
  createEndpoints,
  createRoom,
  memberToken,
  PeerTransport,
} from "fuse-network-fe";
import { MAX_PACKET_BYTES, type TransportEvents } from "fuse-netcode";
import { BallRuntime } from "../online/runtime.js";
import { createRenderer } from "../render/arena.js";
import { Audio } from "./audio.js";
import { mountGame } from "./game-screen.js";
import { landing } from "./landing.js";
import { chosenMap, safeStore, session, NAME_KEY } from "./session.js";
import { installLifecycle } from "./lifecycle.js";
import { chosenAvatar } from "./avatars.js";
import { createRadio } from "./radio.js";
import { createResultsHistory } from "fuse-ui/results-history";

const root = document.querySelector<HTMLElement>("#app")!;
const analytics = startGameAnalytics("ball-bros");
const observePlay = createPlayMetrics(analytics.track, () => performance.now());
const endpoints = createEndpoints(
  {
    basePath: `${import.meta.env.BASE_URL}ballbros/`,
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
  },
  location.origin,
);
const store = safeStore(() => localStorage);
const social = createGameSocial({
  gameId: "ball-bros",
  base: import.meta.env.BASE_URL,
  apiOrigin: import.meta.env.VITE_API_ORIGIN,
  document,
  window,
  fetch: (input, init) => fetch(input, init),
  track: analytics.track,
});
const playerStore = {
  getItem: (key: string) =>
    key === NAME_KEY
      ? (social.playerName(store.getItem(key)) ?? null)
      : store.getItem(key),
  setItem: (key: string, value: string) => store.setItem(key, value),
};
const muted = new URLSearchParams(location.search).has("mute");
const soundKey = "ball-bros-sound";
let soundEnabled = !muted && store.getItem(soundKey) !== "off";
let activeAudio: Audio | undefined;
let activeRadio: ReturnType<typeof createRadio> | undefined;
const sound = {
  forcedMute: muted,
  enabled: () => soundEnabled,
  setEnabled(on: boolean) {
    if (muted) return;
    soundEnabled = on;
    store.setItem(soundKey, on ? "on" : "off");
    if (activeAudio) {
      activeAudio.setMuted(!on);
    }
    activeRadio?.setMuted(!on);
  },
};
const link = (query = "") =>
  endpoints.appUrl(`${query}${muted ? (query ? "&mute" : "?mute") : ""}`);
const navigate = (query = "") => {
  history.pushState(null, "", link(query));
  render();
};
let destroy = () => {};
let generation = 0;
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
  activeAudio = undefined;
  const mode = assignment
    ? {
        ...partyRoomSession(assignment),
        display: assignment.display,
        shared: assignment.shared,
      }
    : session(location.search, store, memberToken);
  const radio = (activeRadio ??= createRadio(
    document,
    import.meta.env.BASE_URL,
    new window.Audio(),
    { store, preview: muted, playOnUnlock: true },
  ));
  radio.setMuted(!soundEnabled);
  radio.enable(mode.kind !== "room" || !mode.shared || mode.display);
  root.replaceChildren();
  root.className = "";
  delete root.dataset.phase;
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
  if (mode.kind === "landing" || mode.kind === "invalid") {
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
    if (mode.kind === "invalid")
      screen.error.textContent =
        "Invalid room code. Check your invite or create a new room.";
  } else {
    const online = mode.kind === "room" ? mode : undefined;
    const settings = assignment
      ? partySettings(assignment.pick.preset, assignment.shared)
      : { display: online?.shared ?? false, mapId: chosenMap(store) };
    let historyPlayer = "";
    const history = party
      ? undefined
      : createResultsHistory({
          fetch: social.reportFetch,
          apiUrl: endpoints.apiUrl,
          gameId: "ball-bros",
          ...(online
            ? { room: { code: online.code, token: online.token } }
            : {}),
          signedIn: social.isSignedIn,
          playerId: () => historyPlayer,
          now: () => performance.now(),
        });
    const stop = mountGame(root, {
      attachHeader,
      party,
      online: online && {
        ...online,
        link: link(`?room=${online.code}`),
        displayLink: link(`?room=${online.code}&display=1`),
      },
      store: playerStore,
      ...(online && !party
        ? { friends: social.friends, roomFriends: social.friends }
        : {}),
      settings,
      qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 240 }),
      audio: (activeAudio = new Audio(!soundEnabled)),
      radio,
      renderer: (parent) => createRenderer(parent, import.meta.env.BASE_URL),
      runtime: (callbacks) => {
        const runtime: BallRuntime = new BallRuntime(
          {
            ...callbacks,
            state(frame, rules) {
              party?.tick(runtime, partyResult(runtime.confirmedFrame()));
              callbacks.state(frame, rules);
            },
            ended() {
              party?.error("The Ball Bros room ended.");
              callbacks.ended?.();
            },
            kicked() {
              party?.error("Your seat was removed from Ball Bros.");
              callbacks.kicked?.();
            },
            ready(id, hostId) {
              historyPlayer = id;
              callbacks.ready(id, hostId);
            },
          },
          online
            ? {
                displayOnly: online.display,
                transport: (events) => {
                  const connect = (callbacks: TransportEvents) =>
                    new PeerTransport(online.code, online.token, callbacks, {
                      apiUrl: endpoints.apiUrl,
                      gameId: "ball-bros",
                      maxFastBytes: MAX_PACKET_BYTES,
                    });
                  return party
                    ? connect(events)
                    : social.transport(
                        online.code,
                        online.token,
                        events,
                        connect,
                      );
                },
              }
            : {},
          online?.code,
          settings,
          chosenAvatar(store),
        );
        return runtime;
      },
      now: () => performance.now(),
      frame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (id) => cancelAnimationFrame(id),
      events: window,
      home: () => navigate(),
      retry: render,
      roomUnavailable(code) {
        if (generation !== mounted) return;
        if (party) return party.error("The Ball Bros room is unavailable.");
        window.history.replaceState(null, "", link());
        render(code);
      },
      base: import.meta.env.BASE_URL,
      search: location.search,
      observePlay,
      history(snapshot) {
        if (online?.display) return;
        history?.observe(snapshot.receipts, snapshot.confirmedTick);
      },
      closeHistory: history?.close,
    });
    destroy = () => {
      stop();
      history?.dispose();
    };
  }
}
window.addEventListener("popstate", () => render());
for (const type of ["pointerdown", "pointerup", "touchend", "keydown", "click"])
  document.addEventListener(type, () => activeRadio?.unlock(), {
    passive: true,
  });
installLifecycle(window, {
  dispose: () => {
    generation++;
    destroy();
    destroy = () => {};
    activeRadio?.destroy();
    activeRadio = undefined;
  },
  restore: render,
});
render();
