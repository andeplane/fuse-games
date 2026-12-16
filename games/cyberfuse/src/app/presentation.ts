import { placement } from "../game/result.js";
import { type CyberfuseSettings, type CyberfuseView } from "../game/index.js";
import { button, requestedRoomSlot } from "fuse-ui";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import type { CyberfuseCallbacks } from "./runtime.js";
import type { RoomView } from "./room.js";
import { showBriefing, showIntermission } from "./missionBriefing.js";
const colors = [
  "#5ce4dc",
  "#ff8b63",
  "#b5ef80",
  "#d5a7ff",
  "#ffe28a",
  "#94baff",
];

type RoomFrame = Parameters<CyberfuseCallbacks["state"]>[0];

function renderResult(view: RoomView, frame: CyberfuseView) {
  const { results, manager, display, settings, me } = view;
  const key = JSON.stringify([
    frame.results,
    frame.winners,
    frame.outcome,
    manager,
  ]);
  if (key === view.lastResult) return;
  view.lastResult = key;
  const dog = settings.mode === "dogfight";
  const winners = frame.results
    .filter((r) => frame.winners.includes(r.id))
    .map((r) => r.name);
  const rows = [...frame.results].sort(
    (a, b) => b.wins - a.wins || b.score - a.score || a.slot - b.slot,
  );
  results.show({
    game: "CYBERFUSE",
    context: dog ? "Dogfight" : "Campaign",
    headline: dog
      ? (winners.join(" & ") || "No survivor") + " · Dogfight over"
      : frame.outcome === "victory"
        ? "Campaign complete"
        : "Squad lost",
    standings: {
      columns: dog ? ["Score", "Wins"] : ["Score", "Bonus", "Kills"],
      rows: rows.map((r) => ({
        id: r.id,
        name: r.name,
        placement: placement(frame.mode, r.wins, rows),
        you: r.id === me,
        color: colors[r.slot % colors.length]!,
        values: dog
          ? [String(r.score), String(r.wins)]
          : [String(r.score), String(r.bonus), String(r.kills)],
      })),
    },
  });
  results.update({
    actions:
      manager && !display
        ? [
            { id: "lobby", label: "Back to lobby" },
            { id: "rematch", label: "Play again", primary: true },
          ]
        : [],
  });
}

function recordPlay(
  view: RoomView,
  frame: RoomFrame,
  current: CyberfuseSettings,
) {
  const { runtime, display, me, solo } = view;
  observeConfirmedPlay(
    view.reportPlay,
    frame,
    () => runtime.confirmedFrame(),
    (f) => ({
      matchId: f.matchId,
      round: f.round,
      roundActive: f.phase === "running",
      roundEnded: f.phase === "between" || f.phase === "over",
      active: f.phase === "running" || f.phase === "between",
      ended: f.phase === "over",
      playerCount: f.world?.actors.filter((a) => a.seat !== null).length ?? 0,
      botCount: f.results.filter((p) => p.bot).length,
      seated: !display && !!f.world?.actors.some((a) => a.seat === me),
      mode: solo ? "solo" : current.display ? "shared" : "online",
    }),
  );
}

function showRoomScreen(view: RoomView) {
  const {
    main,
    phase,
    lobby,
    arena,
    playScreen,
    display,
    between,
    namesForm,
    ownSeat,
    menu,
    manager,
  } = view;
  main.dataset.phase = phase;
  main.dataset.screen = phase === "running" ? "game" : phase;
  lobby.hidden = phase !== "lobby";
  arena.hidden = phase !== "running";
  playScreen.update(phase === "running" && !display);
  between.hidden = phase !== "between";
  namesForm.form.hidden = phase !== "lobby" || !!ownSeat || display;
  menu.update({
    canLobby: manager && !display && phase !== "lobby",
    spectator: !ownSeat || display,
    display,
    touch: matchMedia("(pointer: coarse)").matches,
  });
}

function showRoster(view: RoomView, frame: RoomFrame) {
  const { roster, manager, display, runtime } = view;
  roster.update(
    frame.players.map((s) => ({
      id: s.id,
      slot: s.slot,
      name: s.name,
      avatar: s.avatarId,
      status: s.bot ? "AI" : s.connected ? "READY" : "AWAY",
      host: s.id === frame.managerId,
      color: colors[s.slot % colors.length]!,
    })),
  );
  for (const [id, row] of roster.entries()) {
    if (
      manager &&
      !display &&
      frame.players.find((p) => p.id === id)?.bot &&
      !row.querySelector(".cf-remove")
    ) {
      const remove = button("×", "cf-remove");
      remove.setAttribute("aria-label", "Remove bot");
      remove.onclick = () =>
        runtime.command({ type: "bot", action: "remove", id });
      row.append(remove);
    }
  }
}

function joinRememberedSeat(view: RoomView) {
  const { display, ownSeat, me, remembered, runtime, namesForm } = view;
  if (!display && !ownSeat && me && remembered && !view.joining) {
    view.joining = true;
    runtime.command({
      type: "join",
      name: remembered,
      slot: requestedRoomSlot(namesForm.form),
    });
  }
}

export function present(
  view: RoomView,
  frame: RoomFrame,
  current: CyberfuseSettings,
) {
  view.settings = current;
  recordPlay(view, frame, current);
  const previous = view.phase;
  const phase = frame.phase;
  view.phase = phase;
  view.ownSeat = frame.players.find((s) => s.id === view.me);
  view.mission.syncPilot(frame);
  if (previous !== phase) {
    view.mission.reset();
    if (phase !== "over") {
      view.results.hide();
      view.lastResult = "";
    }
  }
  showRoomScreen(view);
  if (phase === "lobby") {
    const signature = JSON.stringify([
      frame.players,
      frame.loadouts,
      frame.managerId,
      view.me,
      view.manager,
      current,
    ]);
    if (view.lastLobby !== signature || previous !== phase) {
      view.lastLobby = signature;
      showRoster(view, frame);
      showBriefing(view, frame, current);
    }
    joinRememberedSeat(view);
  } else if (phase === "running" && frame.world) {
    view.mission.showMission(frame.world, previous);
  } else if (phase === "between") {
    showIntermission(view, frame, current);
  } else if (phase === "over") renderResult(view, frame);
}
