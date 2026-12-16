import type { RosterMember } from "fuse-ui";
import {
  CAPACITY,
  TICKS_PER_SECOND,
  type DicePlayerView,
  type DiceView,
} from "../game/index.js";

/**
 * What the dice screen shows, as a pure function of the view and who this device is. The screen renders from the
 * view (state), never from events: a rollback can change a roll after it was shown, and events are deduplicated by
 * position, so only the view carries the correction.
 */
export interface Viewer {
  /** This device's member id ("solo" alone, "" before the room service admitted it). */
  me: string;
  /** This device created the room: it starts matches and adds or removes bots. */
  host: boolean;
  solo: boolean;
  /** The shared screen (`?display=1`): it shows the table and never plays. */
  display: boolean;
  /** The room's settings make it one shared screen with phones as controllers. */
  shared: boolean;
}

export interface PlayerRow {
  id: string;
  name: string;
  /** The name as the card shows it: marked when it is this device's seat. */
  label: string;
  score: number;
  /** One mark per round win needed, filled for each won: "●○". */
  wins: string;
  roundWins: number;
  /** Banked plus this turn's total, toward the target, 0 to 1. */
  progress: number;
  current: boolean;
  you: boolean;
  bot: boolean;
  away: boolean;
  winner: boolean;
}
export interface DieModel {
  value: number;
  /** Which of the nine pip cells are lit, row by row. */
  pips: boolean[];
  bust: boolean;
  /** Changes with every roll, even two equal rolls in a row: the screen restarts its roll animation on it. */
  key: string;
  by: string;
}
/** One player's line of the final standings. */
export interface ResultRow {
  id: string;
  slot: number;
  name: string;
  you: boolean;
  bot: boolean;
  /** 1 for the winner; equal round wins and points share a place. */
  place: number;
  roundWins: number;
  rolls: number;
  bestTurn: number;
  busts: number;
}
export interface ResultModel {
  title: string;
  /** Rounds the match took. */
  rounds: number;
  /** Best first. */
  rows: ResultRow[];
  /** The winner's seat, or -1 when they are no longer seated. */
  winnerSlot: number;
  /** This device may start the rematch or return to the lobby. */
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
export interface TableModel {
  screen: "lobby" | "table";
  /** A seated phone in a shared-screen room is a controller: big buttons, its own score. */
  layout: "table" | "controller";
  /** This device has a seat. */
  seated: boolean;
  /** This device should offer its name to join: not seated, not the shared screen. */
  askName: boolean;
  round: string;
  headline: string;
  detail: string;
  players: PlayerRow[];
  you?: PlayerRow;
  die?: DieModel;
  turnTotal: number;
  /** The turn timer, 1 when a turn starts and 0 when it holds by itself; 0 when no turn runs. */
  timer: number;
  seconds: number;
  controls: { visible: boolean; roll: boolean; hold: boolean };
  result?: ResultModel;
  lobby: LobbyModel;
}

/** Pig has no countdown: teach controls for four simulation seconds when a new round first reaches this page. */
export function createRoundControlGuide(): (
  view: DiceView,
  matchId?: string,
) => boolean {
  let round = 0;
  let match = "";
  let openedAtTick = 0;
  let finished = false;
  return (view, matchId = "") => {
    if (view.phase !== "running") {
      round = 0;
      return false;
    }
    if (view.round !== round || matchId !== match) {
      round = view.round;
      match = matchId;
      openedAtTick = view.tick;
      finished = false;
    }
    if (view.tick - openedAtTick >= 4 * TICKS_PER_SECOND) finished = true;
    return !finished;
  };
}

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};
/** The lit cells of a 3×3 die face; a blank face for 0. */
export const pips = (value: number): boolean[] =>
  Array.from({ length: 9 }, (_, cell) => PIPS[value]?.includes(cell) ?? false);

const possessive = (name: string) =>
  `${name.toUpperCase()}${name.endsWith("s") ? "'" : "'S"}`;

function row(view: DiceView, player: DicePlayerView, me: string): PlayerRow {
  const current = view.currentId === player.id,
    banked = player.score + (current ? view.turnTotal : 0);
  const you = player.id === me;
  return {
    id: player.id,
    name: player.name,
    label: you && player.name !== "You" ? `${player.name} (you)` : player.name,
    score: player.score,
    wins: Array.from({ length: view.winsNeeded }, (_, index) =>
      index < player.roundWins ? "●" : "○",
    ).join(""),
    roundWins: player.roundWins,
    progress: Math.min(1, banked / view.target),
    current,
    you,
    bot: player.bot,
    away: !player.bot && !player.connected,
    winner:
      view.winnerId === player.id ||
      (view.phase === "between" && view.roundWinnerId === player.id),
  };
}

function lobby(view: DiceView, viewer: Viewer): LobbyModel {
  const players = view.players,
    host = viewer.host && !viewer.display;
  return {
    members: players.map((player) => ({
      id: player.id,
      slot: player.slot,
      name:
        player.id === viewer.me && player.name !== "You"
          ? `${player.name} (you)`
          : player.name,
      status: player.bot ? "BOT" : player.connected ? "READY" : "AWAY",
      avatar: player.avatarId,
    })),
    canStart: host && players.length >= 2,
    showStart: host,
    note:
      players.length >= 2
        ? host
          ? ""
          : "Waiting for the host to start"
        : viewer.display || !host
          ? "Waiting for players"
          : "Add a bot or invite a friend: two players start a match",
    canAddBot: host && players.length < CAPACITY,
    removable: host
      ? players.filter((player) => player.bot).map((player) => player.id)
      : [],
  };
}

interface TableState {
  view: DiceView;
  viewer: Viewer;
  name: (id: string | undefined) => string;
  seated: boolean;
}
function message({
  view,
  name,
  running,
  yourTurn,
  roll,
  die,
}: TableState & {
  running: boolean;
  yourTurn: boolean;
  roll: DiceView["lastRoll"];
  die: DieModel | undefined;
}) {
  let headline = "",
    detail = "";
  if (view.phase === "lobby") {
    headline = "WAITING FOR PLAYERS";
    detail = `First to ${view.target} wins a round. ${view.winsNeeded} round wins take the match.`;
  } else if (running) {
    headline = yourTurn
      ? "YOUR TURN"
      : view.currentId
        ? `${possessive(name(view.currentId))} TURN`
        : "WAITING";
    if (die?.bust && roll!.id !== view.currentId)
      detail = `${die.by} rolled a 1: bust!`;
    else if (view.turnTotal > 0)
      detail = yourTurn
        ? `Hold to bank ${view.turnTotal}, or roll on`
        : `${view.turnTotal} at risk`;
    else detail = yourTurn ? "Roll the die" : "";
  } else if (view.phase === "between") {
    headline = `${name(view.roundWinnerId).toUpperCase()} WINS ROUND ${view.round}`;
    detail = "Next round starting…";
  } else {
    headline = `${name(view.winnerId).toUpperCase()} WINS THE MATCH`;
    detail = "";
  }
  return { headline, detail };
}

function tableResult({ view, name, viewer, seated }: TableState) {
  const host = viewer.host && !viewer.display;
  const result: ResultModel | undefined =
    view.phase === "over"
      ? {
          title:
            view.winnerId === viewer.me && seated
              ? "YOU WIN!"
              : `${name(view.winnerId).toUpperCase()} WINS`,
          rounds: view.round,
          rows: [...view.players]
            .sort(
              (a, b) =>
                b.roundWins - a.roundWins ||
                b.score - a.score ||
                a.slot - b.slot,
            )
            .map((player) => ({
              id: player.id,
              slot: player.slot,
              name: player.name,
              you: player.id === viewer.me,
              bot: player.bot,
              place:
                1 +
                view.players.filter(
                  (other) =>
                    other.roundWins > player.roundWins ||
                    (other.roundWins === player.roundWins &&
                      other.score > player.score),
                ).length,
              roundWins: player.roundWins,
              rolls: player.rolls,
              bestTurn: player.bestTurn,
              busts: player.busts,
            })),
          winnerSlot:
            view.players.find((player) => player.id === view.winnerId)?.slot ??
            -1,
          host,
          waiting: host ? "" : "Waiting for the host to start a rematch",
        }
      : undefined;
  return result;
}

function turnControls(
  { view, seated }: TableState,
  running: boolean,
  yourTurn: boolean,
) {
  return {
    turnTotal: running ? view.turnTotal : 0,
    timer:
      running && view.turnTicks > 0
        ? Math.max(0, Math.min(1, view.timerTicks / view.turnTicks))
        : 0,
    seconds: running ? Math.ceil(view.timerTicks / TICKS_PER_SECOND) : 0,
    controls: {
      visible: seated,
      roll: yourTurn,
      hold: yourTurn && view.turnTotal > 0,
    },
  };
}

export function presentTable(view: DiceView, viewer: Viewer): TableModel {
  const players = view.players.map((player) => row(view, player, viewer.me)),
    you = players.find((player) => player.you),
    name = (id: string | undefined) =>
      view.players.find((player) => player.id === id)?.name ?? "Someone";
  const seated = you !== undefined && !viewer.display,
    running = view.phase === "running",
    yourTurn = running && seated && view.currentId === viewer.me;
  const roll = view.lastRoll;
  const die: DieModel | undefined = roll && {
    value: roll.value,
    pips: pips(roll.value),
    bust: roll.value === 1,
    key: `${view.round}:${roll.n}`,
    by: name(roll.id),
  };
  const state = { view, name, viewer, seated };
  const { headline, detail } = message({
    ...state,
    running,
    yourTurn,
    roll,
    die,
  });
  const result = tableResult(state);
  return {
    screen: view.phase === "lobby" ? "lobby" : "table",
    layout: viewer.shared && seated ? "controller" : "table",
    seated,
    askName: !seated && !viewer.display && viewer.me !== "",
    round:
      view.phase === "lobby"
        ? `FIRST TO ${view.target}`
        : `ROUND ${view.round} · FIRST TO ${view.target}`,
    headline,
    detail,
    players,
    ...(you ? { you } : {}),
    ...(die ? { die } : {}),
    ...turnControls(state, running, yourTurn),
    ...(result ? { result } : {}),
    lobby: lobby(view, viewer),
  };
}
