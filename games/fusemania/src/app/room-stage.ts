import { setupRankedRun } from "./room-ranked.js";
import type { SongRoom } from "./room-screen.js";
import { el, button, createResultsScreen } from "fuse-ui";
import { createSongHold } from "./song-hold.js";
import { createPlayMenu, createFlash, createHostWatch } from "./play-menu.js";
import { sfx } from "./page-services.js";
import { songs } from "./song-catalog.js";
import { createReportCard } from "./run-card.js";

export function createRoomStage(roomApp: SongRoom) {
  // The song: the canvas, the result over it, the touch pads under it.
  const stage = el("section", "", "fm-stage"),
    screen = el("div", "", "fm-screen"),
    canvas = el("canvas", "", "fm-canvas"),
    note = el("p", "", "fm-note"),
    unlock = el("p", "TAP OR PRESS A KEY FOR SOUND", "fm-unlock"),
    songHold = createSongHold(document),
    holdNote = songHold.element,
    loadFailed = button("THE SONG DID NOT LOAD · RETRY", "fm-unlock fm-retry");

  // The result: the shared results screen, with this device's own run (judgments, timing graph) as a section of it.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: () => roomApp.page.leave(),
    backText: "Leave",
    onAction: (id) => {
      if (id === "menu") roomApp.page.leave();
      else if (id === "primary") resultPrimary();
      else roomApp.runtime.command({ type: "action", action: "lobby" });
    },
  });

  const resultPrimary = () => {
    const action = roomApp.run.model?.result?.primary.action;
    if (action) roomApp.runtime.command({ type: "action", action });
  };

  const card = createReportCard();

  const { rankedStatus, rankedRetry, rankedRun, refreshRankedStatus } =
    setupRankedRun(roomApp);

  // The menu over a song: a pause alone, a player's own menu in a room (`play-menu.ts`).
  const playMenu = createPlayMenu({
    document,
    onResume: () => roomApp.menus.resume(),
    onRestart: () => roomApp.playback.restartSong(),
    onSelect: () => {
      roomApp.page.unpause(true);
      roomApp.runtime.command({ type: "action", action: "lobby" });
    },
    onLeave: roomApp.page.leave,
    onSpeed: (speed) => {
      sfx.blip();
      roomApp.lobby.setSpeed(speed);
    },
  });

  const pauseButton = button("II", "fm-pause-button");

  pauseButton.setAttribute(
    "aria-label",
    roomApp.connection.solo ? "Pause" : "Menu",
  );

  pauseButton.hidden = true;

  /** The speed that was just set, or what the host just did, for a moment over the page. */
  const flash = createFlash(document),
    hostWatch = createHostWatch();

  unlock.hidden = loadFailed.hidden = holdNote.hidden = true;

  loadFailed.onclick = () => songs.retry();

  screen.append(
    canvas,
    unlock,
    holdNote,
    loadFailed,
    pauseButton,
    playMenu.element,
    roomApp.page.roundControls.element,
  );

  return {
    playMenu,
    element: stage,
    screen,
    note,
    canvas,
    pauseButton,
    resultPrimary,
    flash,
    results,
    card,
    holdNote,
    songHold,
    unlock,
    loadFailed,
    rankedStatus,
    rankedRetry,
    hostWatch,
    rankedRun,
    refreshRankedStatus,
  };
}
