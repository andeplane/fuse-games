import type { RosterMember } from "fuse-ui";
import { TUNING, type FuseFrogsView, type Run } from "../game/index.js";

/**
 * What the Fuse Frogs screen shows, as a pure function of the view, who this device is, its own predicted run and
 * the clock taps are stamped with. The screen renders from the view (state), never from events: a rollback can undo a
 * flip, and only the view carries the correction.
 */
export interface Viewer {
  /** This device's member id ("solo" alone, "" before the room service admitted it). */
  me: string;
  /** This device created the room: it starts runs and adds or removes bots. */
  host: boolean;
  solo: boolean;
  /** The shared screen (`?display=1`): it shows every board and never plays. */
  display: boolean;
  /** The room's settings make it one shared screen with phones as the boards. */
  shared: boolean;
}

/** A room holds up to five players. */
export const CAPACITY = 5;
/** How long the "+1.5s" flyout stays by the clock after a clear, ms of game time. */
export const BONUS_SHOW_MS = 1200;

/** One board as the screen draws it: the player's own (predicted) or another's (as the view has it). */
export interface BoardModel {
  id: string;
  name: string;
  /** The name with this device's seat marked YOU. */
  label: string;
  slot: number;
  you: boolean;
  bot: boolean;
  away: boolean;
  run: Run;
  remainingMs: number;
  /** remainingMs as a share of the cap, 0 to 1, for a time bar. */
  fill: number;
  swarms: number;
  warn: boolean;
  done: boolean;
  /** The last clear's bonus while its flyout shows. */
  bonus?: { key: number; ms: number };
}

/** One player's line of the final standings. */
export interface ResultRow {
  id: string;
  slot: number;
  name: string;
  you: boolean;
  bot: boolean;
  /** 1 for the winner; the engine's rank (swarms, then the earlier last clear, then the seat). */
  place: number;
  swarms: number;
  taps: number;
}
export interface ResultModel {
  solo: boolean;
  title: string;
  /** This device's own swarms (0 for a watcher). */
  swarms: number;
  /** A solo run: the best before this one, and whether this run beat it. */
  best?: number;
  newBest: boolean;
  /** Best first. */
  rows: ResultRow[];
  /** The winner's seat, or -1 when there is none. */
  winnerSlot: number;
  /** This device may start the next run or return to the lobby. */
  host: boolean;
  waiting: string;
}
export interface LobbyModel {
  members: RosterMember[];
  canStart: boolean;
  showStart: boolean;
  note: string;
  canAddBot: boolean;
  /** The bots this device may remove. */
  removable: string[];
}
export interface FrogsModel {
  screen: "lobby" | "play";
  /**
   * `solo` and `room` play on this device; `controller` is a phone seated in a Shared TV room (its board alone);
   * `display` is the TV (every board, no input); `watch` is a page in the room without a seat.
   */
  layout: "solo" | "room" | "controller" | "display" | "watch";
  seated: boolean;
  /** This device should offer its name to join: not seated, not the shared screen. */
  askName: boolean;
  /** A run is on (countdown included) and the result is not up: the stage takes the screen. */
  live: boolean;
  /** 3, 2, 1 before a room's first board; 0 once boards are open. */
  countdown: number;
  /** This device's own board may take a tap now. */
  canTap: boolean;
  own?: BoardModel;
  /** Everyone else, by seat: the small chips in a room. */
  others: BoardModel[];
  /** Every player, by seat: the Shared TV's boards. */
  boards: BoardModel[];
  result?: ResultModel;
  lobby: LobbyModel;
}

const label = (name: string, you: boolean) =>
  you ? (name === "You" ? "YOU" : `${name} · YOU`) : name;

function board(
  player: FuseFrogsView["players"][number],
  run: Run,
  me: string,
  clockMs: number,
  startMs: number,
): BoardModel {
  const you = player.id === me;
  // Before the start the clock shows what the run starts with, not the countdown on top.
  const at = Math.max(clockMs, startMs);
  const remainingMs = run.done ? 0 : Math.max(0, run.deadlineMs - at);
  const showBonus =
    run.lastClearMs > 0 &&
    run.lastBonusMs > 0 &&
    clockMs >= run.lastClearMs &&
    clockMs - run.lastClearMs < BONUS_SHOW_MS;
  return {
    id: player.id,
    name: player.name,
    label: label(player.name, you),
    slot: player.slot,
    you,
    bot: player.bot,
    away: !player.bot && !player.connected,
    run,
    remainingMs,
    fill: Math.max(0, Math.min(1, remainingMs / TUNING.capMs)),
    swarms: run.swarms,
    warn: !run.done && remainingMs > 0 && remainingMs <= TUNING.warnMs,
    done: run.done,
    ...(showBonus
      ? {
          bonus: {
            key: run.lastClearMs,
            ms: run.lastBonusMs,
          },
        }
      : {}),
  };
}

function lobby(view: FuseFrogsView, viewer: Viewer): LobbyModel {
  const players = view.players,
    host = viewer.host && !viewer.display;
  return {
    members: players.map((player) => ({
      id: player.id,
      slot: player.slot,
      name: label(player.name, player.id === viewer.me),
      status: player.bot ? "BOT" : player.connected ? "READY" : "AWAY",
      avatar: player.avatarId,
    })),
    canStart: host && players.length >= 1,
    showStart: host,
    note:
      players.length >= 1
        ? host
          ? ""
          : "Waiting for the host to start"
        : viewer.display || !host
          ? "Waiting for players"
          : "Take a seat, add AI or invite friends",
    canAddBot: host && players.length < CAPACITY,
    removable: host
      ? players.filter((player) => player.bot).map((player) => player.id)
      : [],
  };
}

const swarmsText = (n: number) => `${n} ${n === 1 ? "SWARM" : "SWARMS"}`;

function result(
  view: FuseFrogsView,
  viewer: Viewer,
  seated: boolean,
  best: number | undefined,
): ResultModel {
  const rows: ResultRow[] = view.players
    .filter((player) => player.playing)
    .sort((a, b) => a.rank - b.rank || a.slot - b.slot)
    .map((player) => ({
      id: player.id,
      slot: player.slot,
      name: player.name,
      you: player.id === viewer.me,
      bot: player.bot,
      place: player.rank,
      swarms: player.swarms,
      taps: player.taps,
    }));
  const mine = rows.find((row) => row.you);
  const swarms = seated ? (mine?.swarms ?? 0) : 0;
  const winner = view.players.find((player) => player.id === view.winnerId);
  const host = viewer.host && !viewer.display;
  const solo = viewer.solo;
  const newBest = solo && swarms > 0 && (best === undefined || swarms > best);
  return {
    solo,
    title: solo
      ? swarmsText(swarms)
      : winner?.id === viewer.me && seated
        ? "YOU WIN!"
        : winner
          ? `${winner.name.toUpperCase()} WINS`
          : "TIME!",
    swarms,
    ...(solo && best !== undefined ? { best } : {}),
    newBest,
    rows,
    winnerSlot: winner?.slot ?? -1,
    host,
    waiting: host ? "" : "Waiting for the host to start the next run",
  };
}

function countdownFor(view: FuseFrogsView, running: boolean, clock: number) {
  return running && clock < view.startMs
    ? Math.max(1, Math.ceil((view.startMs - clock) / 1000))
    : 0;
}

function screenLayout(viewer: Viewer, seated: boolean): FrogsModel["layout"] {
  if (viewer.display) return "display";
  if (!seated) return "watch";
  if (viewer.solo) return "solo";
  return viewer.shared ? "controller" : "room";
}

function tapEnabled(
  running: boolean,
  seated: boolean,
  countdown: number,
  ownBoard: BoardModel | undefined,
) {
  return (
    running &&
    seated &&
    countdown === 0 &&
    !!ownBoard &&
    !ownBoard.done &&
    ownBoard.remainingMs > 0
  );
}

function activeBoards(
  view: FuseFrogsView,
  viewer: Viewer,
  ownBoard: BoardModel | undefined,
) {
  return view.players
    .filter((player) => player.playing)
    .sort((a, b) => a.slot - b.slot)
    .map((player) =>
      player.id === viewer.me && ownBoard
        ? ownBoard
        : board(player, player, viewer.me, view.nowMs, view.startMs),
    );
}

/**
 * The screen for one frame. `own` is this device's predicted run (a tap shows before the log has it); `clockMs` is the
 * clock taps are stamped with, so the time left is what the rules will judge the next tap against. `best` is the
 * solo best as it stood before this run.
 */
export function presentFrogs(
  view: FuseFrogsView,
  viewer: Viewer,
  own: Run | undefined,
  clockMs: number,
  best?: number,
): FrogsModel {
  const running = view.phase === "running",
    over = view.phase === "over";
  const playing = running || over;
  const me = view.players.find((player) => player.id === viewer.me);
  // A seat taken after the start has no run this match: it watches until the next.
  const seated =
    me !== undefined && !viewer.display && (!playing || me.playing);
  const clock = running ? clockMs : view.nowMs;
  const ownBoard =
    seated && playing
      ? board(me!, own ?? me!, viewer.me, clock, view.startMs)
      : undefined;
  const boards = playing ? activeBoards(view, viewer, ownBoard) : [];
  const countdown = countdownFor(view, running, clock);
  return {
    screen: view.phase === "lobby" ? "lobby" : "play",
    layout: screenLayout(viewer, seated),
    seated,
    askName: !me && !viewer.display && viewer.me !== "",
    live: running,
    countdown,
    canTap: tapEnabled(running, seated, countdown, ownBoard),
    ...(ownBoard ? { own: ownBoard } : {}),
    others: boards.filter((entry) => !entry.you),
    boards,
    ...(over ? { result: result(view, viewer, seated, best) } : {}),
    lobby: lobby(view, viewer),
  };
}
