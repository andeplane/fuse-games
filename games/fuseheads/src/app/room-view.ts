import { el } from "fuse-ui";
import type { FuseheadsSettings } from "../game/index.js";
import { getLevel } from "../levels/index.js";
import { resultReport } from "./result-report.js";
import type { FuseheadsCallbacks } from "./runtime.js";
import { sound } from "./page.js";
import type { RoomScreen } from "./room-screen.js";
import type { Viewer } from "./room-session.js";

const COLORS = ["#9ad551", "#67c3ee"];
type RoomFrame = Parameters<FuseheadsCallbacks["state"]>[0];

function createResultView({ results }: RoomScreen, viewer: Viewer) {
  const { display } = viewer;
  /** What the results screen last showed: it is rebuilt only when the result itself changed. */
  let shownResult = "";
  let stopFinale: (() => void) | undefined;
  function showResults(frame: RoomFrame) {
    if (frame.phase !== "over") {
      if (results.open) {
        stopFinale?.();
        stopFinale = undefined;
        results.hide();
        shownResult = "";
      }

      return;
    }
    const report = resultReport(frame, viewer.me);
    const key = JSON.stringify(report);
    if (key !== shownResult) {
      stopFinale?.();
      const finale =
        frame.world?.pack === "original" && frame.outcome === "cleared"
          ? el("div")
          : undefined;
      if (finale)
        report.sections = [{ title: "Grand finale", content: [finale] }];
      results.show(report);
      shownResult = key;
      if (finale)
        void import("../art/finale.js").then(({ createFinale }) => {
          if (finale.isConnected) stopFinale = createFinale(finale);
        });
    }
    results.update({
      actions:
        viewer.host && !display
          ? [
              { id: "lobby", label: "Lobby" },
              { id: "rematch", label: "Play again", primary: true },
            ]
          : [],
    });
  }
  return { showResults, stop: () => stopFinale?.() };
}

function showLobby(
  { roster, start, lobbyNote, pack, sharedTv }: RoomScreen,
  viewer: Viewer,
  frame: RoomFrame,
  settings: Parameters<FuseheadsCallbacks["state"]>[1],
) {
  const { display, solo } = viewer;
  roster.update(
    frame.players.map((p) => ({
      id: p.id,
      slot: p.slot,
      name: p.name,
      avatar: p.avatarId,
      host: p.id === frame.managerId,
      status: p.connected ? "Ready" : "Away",
      color: COLORS[p.slot]!,
    })),
  );
  start.hidden = !viewer.host || display;
  start.disabled = !frame.players.some((p) => p.connected);
  lobbyNote.textContent = viewer.host ? "" : "Waiting for the host";
  pack.select.disabled = !viewer.host || display;
  pack.select.value = settings.pack;
  sharedTv.update(viewer.shared, viewer.host && !display && !solo);
}

function showLevel(
  { table, arena, playScreen, canvas, roundLine, pad }: RoomScreen,
  canControl: boolean,
  frame: RoomFrame,
  seat: RoomFrame["players"][number] | undefined,
  controller: boolean,
) {
  if (frame.world && !document.hidden)
    sound.observe(frame.matchId, frame.world);
  if (frame.world && !table.hidden) {
    const level = getLevel(frame.round, frame.world.pack);
    const label = level.name + " · " + level.stage;
    if (!controller) arena.draw(frame.world, playScreen.mode() !== "off");
    canvas.hidden = controller;
    const actor = frame.world.players.find((p) => p.slot === seat?.slot);
    roundLine.textContent =
      frame.phase === "between"
        ? label + " cleared!"
        : controller && actor
          ? seat?.name +
            " · " +
            actor.score +
            " pts · " +
            actor.lives +
            " lives"
          : label;
    pad.element.hidden = !canControl;
  }
}

export function createRoomView(screen: RoomScreen, viewer: Viewer) {
  const { inputs, menu, main, table, playScreen, lobby, nameEntry } = screen;
  const { display } = viewer;
  const { showResults, stop } = createResultView(screen, viewer);
  let canControl = false;
  let inputScope = "";
  function syncControl(
    frame: RoomFrame,
    seat: RoomFrame["players"][number] | undefined,
    seated: boolean,
  ) {
    const scope = frame.matchId + ":" + frame.round;
    canControl =
      seated &&
      Boolean(seat?.participating && seat.connected) &&
      frame.phase === "running";
    if (inputScope !== scope || !canControl) inputs.clear();
    inputScope = scope;
  }

  function updateMenu({
    controller,
    seated,
    lobbyOpen,
  }: {
    controller: boolean;
    seated: boolean;
    lobbyOpen: boolean;
  }) {
    menu.update({
      canLobby: viewer.host && !display && !lobbyOpen,
      display,
      touch: controller || window.matchMedia("(pointer: coarse)").matches,
      spectator: !seated,
    });
  }

  function showRoomScreen(
    frame: RoomFrame,
    {
      controller,
      lobbyOpen,
      askName,
    }: { controller: boolean; lobbyOpen: boolean; askName: boolean },
  ) {
    main.dataset.phase = frame.phase;
    main.dataset.round = String(frame.round);
    main.dataset.controller = String(controller);
    table.hidden = lobbyOpen || frame.phase === "over";
    playScreen.update(!screen.over && !table.hidden && !display && !controller);
    lobby.hidden = !lobbyOpen;
    nameEntry.form.hidden = !askName;
  }
  return {
    syncControl,
    updateMenu,
    showRoomScreen,
    showResults,
    stop,
    canControl: () => canControl,
    showLobby: (frame: RoomFrame, settings: FuseheadsSettings) =>
      showLobby(screen, viewer, frame, settings),
    showLevel: (
      frame: RoomFrame,
      seat: RoomFrame["players"][number] | undefined,
      controller: boolean,
    ) => showLevel(screen, canControl, frame, seat, controller),
  };
}
