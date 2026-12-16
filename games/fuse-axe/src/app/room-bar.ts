import QRCode from "qrcode";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { type View } from "../online/game.js";
import { AxeAudio } from "./audio/director.js";
import { WebAudioBackend } from "./audio/web-backend.js";
import {
  AXE_CONTROLS,
  AXE_TOUCH_CONTROLS,
  AXE_GOAL,
  showAxeRoundControls,
} from "./control-guide.js";
import { type Model } from "./presenter.js";
import { store, names, query } from "./page-services.js";
import { header } from "./page-header.js";
import type { RoomPage } from "./room-page.js";
import {
  createTopBar,
  createGameMenu,
  createNotice,
  createRoundControls,
  el,
} from "fuse-ui";

type Notice = ReturnType<typeof createNotice>;
function announcer({
  status,
  live,
  problem,
}: {
  status: Notice;
  live: Notice;
  problem: Notice;
}) {
  return (text: string, tone: "info" | "error") => {
    if (tone === "error") {
      status.clear();
      live.clear();
      problem.show(text, "error");
    } else {
      problem.clear();
      status.show(text, "info");
      live.show(text, "info");
    }
  };
}

export function createRoomBar(page: RoomPage) {
  const { display, code, joinLink, viewer } = page;
  // ---- the page ----
  // The room's state is one line: at the lobby's foot while the room waits, beside the menu while a run is on.
  // What went wrong is said apart from it, above the room, so a failure is never a quiet line at the foot.
  const status = createNotice({ className: "fa-status" }),
    live = createNotice({ className: "fa-live" }),
    problem = createNotice({ className: "fa-alert" }),
    tvInvite = el("div", "", "fa-tv-invite"),
    tvQr = el("img", "", "fa-tv-qr");
  tvQr.alt = `QR code to join room ${code}`;
  tvInvite.append(tvQr, el("span", "SCAN TO JOIN"));
  if (display)
    void QRCode.toDataURL(joinLink, { margin: 1, width: 160 }).then(
      (url) => {
        tvQr.src = url;
      },
      // Without a code the header says nothing of it; the room's code beside it is still there to type.
      () => tvInvite.remove(),
    );
  const say = announcer({ status, live, problem });
  // The host can take the room back to the lobby, and its hero picker, from a run.
  const menu = createGameMenu({
    controls: AXE_CONTROLS,
    touchControls: AXE_TOUCH_CONTROLS,
    goal: AXE_GOAL,
    onLobby: () => page.runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => page.leaveRoom(),
    onOpenChange: (open) => {
      page.letGo();
      if (
        !open &&
        !page.model?.askName &&
        (page.model?.screen === "play" || page.model?.screen === "controller")
      ) {
        // Menu closure returns keys to the run, including J/Z on its continue card.
        // A focused MENU button would reopen the menu on Enter instead.
        page.main.focus({ preventScroll: true });
      }
    },
  });
  const roundControls = createRoundControls({
    controls: AXE_CONTROLS,
    touchControls: AXE_TOUCH_CONTROLS,
    goal: AXE_GOAL,
  });
  // Sound: this browser's MUSIC and EFFECTS choices, kept; `?mute` silences the page and leaves them alone.
  const muted = query.has("mute"),
    audio = new AxeAudio(new WebAudioBackend(true), store, names, muted);
  // Browsers hold audio until a gesture; every gesture retries, since a phone can suspend it again later.
  for (const type of ["pointerdown", "keydown", "touchend"] as const)
    window.addEventListener(type, () => audio.unlock(), {
      capture: true,
      passive: true,
    });
  // The room's code is on its invitation, and in the lobby its state is at the lobby's foot: the bar holds the
  // state only while a run is on.
  const top = header([live.element, tvInvite, menu.element]);

  createTopBar({
    element: top,
    sound: {
      enabled: () => audio.music || audio.effects,
      forcedMute: muted,
      setEnabled: (on) => {
        audio.setMusic(on);
        audio.setEffects(on);
        if (on) audio.unlock();
      },
    },
    onOpenChange: (open) => {
      if (open) page.letGo();
    },
  });
  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));

  function syncControlsGuide(next: Model, view: View) {
    menu.update({
      canLobby: next.canReturn,
      display,
      touch: next.pads && viewer.touch,
      spectator: display || !next.seated,
    });
    roundControls.update({
      round: `${view.matchId}:${view.round}:${!!view.world?.camp}`,
      visible: showAxeRoundControls(view),
      display,
      touch: display || (next.pads && viewer.touch),
      spectator: !display && !next.seated,
    });
  }

  return {
    say,
    menu,
    roundControls,
    status,
    problem,
    tvInvite,
    audio,
    top,
    modalOpen,
    syncControlsGuide,
  };
}
