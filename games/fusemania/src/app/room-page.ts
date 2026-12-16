import { type Room } from "./room-connection.js";
import QRCode from "qrcode";
import type { SongRoom } from "./room-screen.js";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import {
  createInviteCard,
  createNotice,
  createGameMenu,
  createRoundControls,
  createTopBar,
} from "fuse-ui";
import { createPauseClock } from "./pause.js";
import { withFlags, endpoints } from "./page-services.js";
import { guide, quickGuide, header } from "./page-header.js";

const QR_WIDTH_PX = 360;

export function createRoomPage(roomApp: SongRoom) {
  const leave = () => {
    roomApp.events.history.close(roomApp.events.historySnapshot, () => {
      roomApp.runtime.stop();
      location.href = withFlags(endpoints.appUrl());
    });
  };

  // ---- the page ----
  // The quiet states sit at the lobby's foot; what went wrong is said over whatever the page shows.
  const status = createNotice({ className: "fm-status" }),
    problem = createNotice({ className: "fm-alert" });

  problem.element.setAttribute("role", "alert");

  const say = (text: string, tone: "info" | "error") => {
    if (tone === "error") {
      status.clear();
      problem.show(text, "error");
    } else {
      problem.clear();
      status.show(text, "info");
    }
  };

  /** Lets go of every key and pad: a menu opened, or the page lost focus. */
  let letGoAll = () => {};

  // ---- a solo song can be paused: its room clock is this one, and it stops ----
  const pauseClock = createPauseClock(() => performance.now());

  /** Stops a solo song that is playing, and takes the pause away without a count-in. */
  let pause = () => {},
    unpause = (_leaving = false) => {};

  /** When a menu last closed: the Escape that closed it is not also a pause key. */
  let menuClosedAt = Number.NEGATIVE_INFINITY;

  const menuMoved = (open: boolean) => {
    if (open) {
      letGoAll();
      pause();
    } else menuClosedAt = performance.now();
  };

  const menu = createGameMenu({
    ...guide(),
    onLobby: () => {
      unpause(true);
      roomApp.runtime.command({ type: "action", action: "lobby" });
    },
    onLeave: leave,
    onOpenChange: menuMoved,
  });

  const roundControls = createRoundControls(quickGuide());

  // The room's code is on its invitation and its state at the lobby's foot: the bar holds neither.
  const top = roomApp.connection.party
    ? undefined
    : header([menu.element], () => roomApp.lobby.panel);

  if (top)
    createTopBar({
      music: false,
      element: top,
      onOpenChange: menuMoved,
    });

  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));

  return {
    leave,
    get unpause() {
      return unpause;
    },
    set unpause(value: typeof unpause) {
      unpause = value;
    },
    roundControls,
    pauseClock,
    get letGoAll() {
      return letGoAll;
    },
    set letGoAll(value: typeof letGoAll) {
      letGoAll = value;
    },
    top,
    problem,
    status,
    get pause() {
      return pause;
    },
    set pause(value: typeof pause) {
      pause = value;
    },
    menu,
    say,
    get menuClosedAt() {
      return menuClosedAt;
    },
    modalOpen,
  };
}

export function showInvitation(
  { code, solo, party }: Room,
  lobbyMain: HTMLElement,
) {
  if (solo || party) return;
  const invite = createInviteCard({
    code,
    link: endpoints.appUrl(`?room=${code}`),
    qr: (text) => QRCode.toDataURL(text, { margin: 1, width: QR_WIDTH_PX }),
  });
  lobbyMain.append(invite.element);
  return invite.element;
}
