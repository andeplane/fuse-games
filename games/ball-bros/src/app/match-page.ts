import QRCode from "qrcode";
import type { createPageAudio } from "./page-audio.js";
import { createMatchSession } from "./match-session.js";
import {
  type createPartyGame,
  type partyGameSession,
} from "fuse-ui/party-game";
import { partySettings } from "./party.js";
import { createRenderer } from "../render/arena.js";
import { mountGame, type ScreenOptions } from "./game-screen.js";
import { chosenMap, type Session } from "./session.js";
import type { Radio } from "./radio.js";
import type { PlayerServices } from "./player-services.js";

interface MatchPage {
  online: Extract<Session, { kind: "room" }> | undefined;
  assignment: ReturnType<typeof partyGameSession>;
  party: ReturnType<typeof createPartyGame>;
  services: PlayerServices;
  attachHeader: NonNullable<ScreenOptions["attachHeader"]>;
  playback: ReturnType<typeof createPageAudio>;
  radio: Radio;
  link: (query?: string) => string;
  home: () => void;
  retry: () => void;
  roomUnavailable: (code: string) => void;
}
export function mountMatchPage(
  root: HTMLElement,
  {
    online,
    assignment,
    party,
    services,
    attachHeader,
    playback,
    radio,
    link,
    home,
    retry,
    roomUnavailable,
  }: MatchPage,
) {
  const { social, store, playerStore, observePlay } = services;
  const settings = assignment
    ? partySettings(assignment.pick.preset, assignment.shared)
    : { display: online?.shared ?? false, mapId: chosenMap(store) };
  const { history, createRuntime } = createMatchSession({
    online,
    party,
    settings,
    services,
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
    audio: playback.createEffects(),
    radio,
    renderer: (parent) => createRenderer(parent, import.meta.env.BASE_URL),
    runtime: createRuntime,
    now: () => performance.now(),
    frame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => cancelAnimationFrame(id),
    events: window,
    home,
    retry,
    roomUnavailable,
    base: import.meta.env.BASE_URL,
    search: location.search,
    observePlay,
    history(snapshot) {
      if (online?.display) return;
      history?.observe(snapshot.receipts, snapshot.confirmedTick);
    },
    closeHistory: history?.close,
  });
  return () => {
    stop();
    history?.dispose();
  };
}
