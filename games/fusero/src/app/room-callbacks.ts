import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { roomFailure } from "fuse-ui/room-session";
import type { View, Settings } from "../online/game.js";
import type { FuseroCallbacks } from "../online/runtime.js";
import { COLORS } from "./arena.js";
import { metrics, audio, controlHints } from "./app-shell.js";
import { showMatch } from "./scoreboard.js";
import type { RoomUi } from "./room-ui.js";
import type { RoomContext } from "./room-context.js";

function recordFrame(ctx: RoomContext, frame: View, settings: Settings) {
  const { display, solo } = ctx;
  observeConfirmedPlay(
    metrics,
    frame,
    () => ctx.runtime.confirmedFrame(),
    (view) => ({
      matchId: view.matchId,
      round: view.round,
      active: view.stage === "running" && view.world?.phase === "play",
      roundActive: view.stage === "running" && view.world?.phase === "play",
      ended: view.stage === "over",
      roundEnded: view.stage === "over",
      seated:
        !display &&
        view.seats.some((seat) => seat.id === ctx.me && !seat.watcher),
      playerCount: view.seats.filter((seat) => !seat.watcher).length,
      botCount: view.seats.filter((seat) => seat.bot).length,
      mode: solo ? "solo" : settings.display ? "shared" : "online",
    }),
  );
}

interface LobbyState {
  own: boolean;
  inLobby: boolean;
}
function showRoster(
  ctx: RoomContext,
  ui: RoomUi,
  seats: View["seats"],
  { own, inLobby }: LobbyState,
) {
  const { host, me, display, solo } = ctx;
  const { nameEntry, roster, start, addBot, tv, note } = ui;
  nameEntry.form.hidden = display || !!own || !inLobby;
  roster.update(
    seats.map((seat) => ({
      ...seat,
      removableBot: host && seat.bot,
      host: false,
      you: seat.id === me,
      color: COLORS[seat.slot % COLORS.length]!,
    })),
  );
  start.hidden = !host || display;
  start.disabled = seats.length === 0;
  addBot.hidden = !host || seats.length >= 5 || display;
  tv.hidden = solo || display || !host;
  note.textContent =
    seats.length === 0
      ? "Take a seat, add a bot or invite a friend to start."
      : host
        ? "Ready when you are."
        : "Waiting for the host to start.";
}
function showLobby(
  ctx: RoomContext,
  ui: RoomUi,
  frame: View,
  previousStage: View["stage"] | undefined,
) {
  const { host, me, display } = ctx;
  const {
    main,
    playScreen,
    lobby,
    lobbyStatus,
    connection,
    status,
    play,
    canvas,
  } = ui;
  const { pendingSettings } = ui.options;
  const seats = frame.seats.filter((seat) => !seat.watcher),
    own = seats.find((seat) => seat.id === me),
    inLobby = frame.stage === "lobby";
  if (!inLobby || !host) pendingSettings.clear();
  else pendingSettings.answered(frame.settings);
  main.dataset.phase = frame.stage;
  main.dataset.round = String(frame.round);
  playScreen.update(frame.stage === "running" && !display && !!own);
  lobby.hidden = !inLobby;
  const statusHome = inLobby ? lobbyStatus : connection;
  if (status.element.parentElement !== statusHome)
    statusHome.append(status.element);
  play.hidden = inLobby;
  if (
    previousStage !== "running" &&
    frame.stage === "running" &&
    !display &&
    !document.querySelector("dialog[open]")
  )
    canvas.focus({ preventScroll: true });
  const state = { own: !!own, inLobby };
  showRoster(ctx, ui, seats, state);
  return state;
}

function updateMenu(
  ctx: RoomContext,
  ui: RoomUi,
  { own, inLobby }: LobbyState,
  remembered: string | undefined | null,
) {
  const { menu } = ui;
  const { host, display } = ctx;
  menu.update({
    controls: controlHints(),
    canLobby: host && !inLobby && !display,
    display,
    touch: matchMedia("(pointer: coarse)").matches,
    spectator: display || !own,
  });
  if (inLobby && !own && !display && remembered && !ctx.joined) {
    ctx.joined = true;
    ctx.runtime.command({ type: "join", name: remembered });
  }
  if (own) ctx.joined = false;
}

export function roomCallbacks(
  ctx: RoomContext,
  ui: RoomUi,
  remembered: string | undefined | null,
): FuseroCallbacks {
  const { status, controls, results, playScreen } = ui;
  return {
    state(frame, settings) {
      const previousStage = ctx.last?.stage;
      ctx.last = frame;
      if (frame.stage !== "over") {
        results.hide();
        ui.resultKey = "";
      }
      void audio.observe(frame.world?.effects ?? [], frame.matchId);
      if (previousStage !== frame.stage) controls.release();

      recordFrame(ctx, frame, settings);
      const lobby = showLobby(ctx, ui, frame, previousStage);
      const { own } = lobby;
      const { selecting, preset } = ui.loadouts.update(
        frame,
        own,
        ui.changeWeapons,
      );
      ui.options.update(frame, settings, preset);
      updateMenu(ctx, ui, lobby, remembered);
      showMatch(ui, ctx, frame, { own, selecting });
    },
    event() {},
    status: (text) => status.show(roomFailure(text)),
    ready(id, creator) {
      ctx.me = id;
      ctx.host = creator;
    },
    ended() {
      controls.release();
      playScreen.destroy();
      status.show("Room ended. Return to the menu to reconnect.", "error");
    },
  };
}
