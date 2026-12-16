import type { Format } from "../engine/index.js";
import { teamOfSlot, teamsIn, type View } from "../online/game.js";

import { lobbyOf, plural, SCORING_CHOICES, TEAM_NAMES } from "./lobby-model.js";
export {
  BOT_CHOICES,
  MODE_CHOICES,
  SCORING_CHOICES,
  TEAM_NAMES,
} from "./lobby-model.js";
export {
  createPointWatch,
  POINT_SETTLE_STEPS,
  type PointReport,
} from "./point-watch.js";

/**
 * What the page shows, decided from one frame: the screen (lobby, the court, or a phone controller for a shared
 * screen), the lobby's roster, scoring and bot choices and buttons, the two sides, the line a controller reads and the
 * match result. Pure, so the decisions are unit-tested; `room-view.ts` puts them on the page.
 */
export interface Viewer {
  me: string;
  host: boolean;
  solo: boolean;
  /** This page is the shared TV: it shows the court and never plays. */
  display: boolean;
}

/** One blob of the match. */
export interface Side {
  id: string;
  /** Its blob slot; even slots play the left side (three teams of two, slot % 3 is the team). */
  slot: number;
  /** Its team: its side on two sides, or three teams of two, 0–2. */
  team: number;
  /** The side it plays now; three teams of two, −1 while it waits off court. */
  side: 0 | 1 | -1;
  name: string;
  you: boolean;
  bot: boolean;
  /** The seat is gone or its device is not connected. */
  away: boolean;
  score: number;
}
export interface Model {
  screen: "lobby" | "play" | "controller";
  askName: boolean;
  seated: boolean;
  /** This device has a blob in the match being played: its controls are live. */
  riding: boolean;
  /** This device's blob slot in the match, or −1. */
  localSlot: number;
  /** This device's side in the match, or −1 (three teams of two, also while it waits off court). */
  localSide: 0 | 1 | -1;
  /** The control guide shows for a match's first serve; `guideKey` names that match. */
  controlsVisible: boolean;
  guideKey: string;
  lobby: {
    members: {
      id: string;
      name: string;
      slot: number;
      bot: boolean;
      connected: boolean;
      you: boolean;
    }[];
    watchers: number;
    canAddBot: boolean;
    removable: string[];
    showStart: boolean;
    canStart: boolean;
    /** Seats START fills with bots first: two or three a side starts with whoever is seated and bots for the rest. */
    fill: number;
    editable: boolean;
    note: string;
    /** A bot is seated: the level choice matters. */
    hasBot: boolean;
  };
  /** The match's blobs in slot order. */
  sides: Side[];
  /**
   * Each side's label: its player, or its team, "A & B" or "A, B & C"; three teams of two, the waiting team's third.
   */
  names: readonly string[] | undefined;
  /** Each blob's name by slot, for the tags under blobs two and three a side. */
  tags: readonly string[];
  /** The scoring rule of the match being played (or the lobby's choice), in words. */
  scoringName: string;
  /** One line for a phone controller: the score, a point, the result. */
  status: string;
  /** A line under the court for a device that is not playing. */
  note: string;
  result: {
    title: string;
    /** The final score in words: "A 15 – 11 B", or the three teams' points. */
    score: string;
    /** Every player, the winning team first: for the standings. */
    rows: ResultRow[];
    lines: string[];
    host: boolean;
    waiting: string;
  } | null;
}

/** One player on the result. */
export interface ResultRow {
  id: string;
  slot: number;
  team: number;
  /** The team's name, where a team is more than one player: "PINK". */
  teamName: string;
  name: string;
  you: boolean;
  bot: boolean;
  /** 1 for the winning team; teammates share a place. */
  place: number;
  /** The team's points. */
  points: number;
  /** How often this player touched the ball. */
  touches: number;
}

/** A side's players as one label: "A", "A & B" or "A, B & C". */
export const teamLabel = (names: readonly string[]): string =>
  names.length > 2
    ? `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`
    : names.join(" & ");

/** The closed snapshot may still show the previous match after the host starts a rematch. */
export function matchOutcome(
  current: View,
  closed: View | undefined,
  solo: boolean,
): View | null {
  if (solo) return current;
  return closed?.matchId === current.matchId ? closed : null;
}

type MatchWorld = NonNullable<View["world"]>;

function identifySides(
  view: View,
  viewer: Viewer,
  world: MatchWorld,
  outcome: View | null,
  format: Format,
): Side[] {
  const kings = format === "2v2v2",
    scoreWorld = outcome?.world;
  return view.roster.map((entrant) => {
    const seat = view.seats.find((each) => each.id === entrant.id);
    const blob = world.blobs[entrant.slot],
      team = teamOfSlot(entrant.slot, format);
    return {
      id: entrant.id,
      slot: entrant.slot,
      team,
      side: !blob || blob.benched ? -1 : blob.side,
      name: entrant.name,
      you: entrant.id === viewer.me,
      bot: entrant.bot,
      away: !entrant.bot && (!seat || seat.away || !seat.connected),
      score: kings
        ? (scoreWorld?.points[team] ?? 0)
        : (scoreWorld?.score[team === 1 ? 1 : 0] ?? 0),
    };
  });
}

function confirmedScore(
  scoreWorld: View["world"] | undefined,
  kings: boolean,
): string {
  return !scoreWorld
    ? "Confirming score…"
    : kings
      ? [0, 1, 2]
          .map((team) => `${TEAM_NAMES[team]} ${scoreWorld.points[team] ?? 0}`)
          .join(" · ")
      : `${scoreWorld.score[0]} – ${scoreWorld.score[1]}`;
}

function finishedStatus(
  scoreWorld: View["world"] | undefined,
  kings: boolean,
  localTeam: number,
  score: string,
): string {
  const winningTeam =
    !scoreWorld || scoreWorld.winner === -1
      ? -1
      : kings
        ? scoreWorld.onCourt[scoreWorld.winner]
        : scoreWorld.winner;
  if (localTeam === -1) return score;
  return winningTeam === localTeam ? "YOU WIN!" : "YOU LOSE";
}

function matchStatus(
  world: MatchWorld,
  outcome: View | null,
  kings: boolean,
  localTeam: number,
  localSide: -1 | 0 | 1,
): string {
  const scoreWorld = outcome?.world;
  const score = confirmedScore(scoreWorld, kings);
  if (outcome?.stage === "over")
    return finishedStatus(scoreWorld, kings, localTeam, score);
  if (kings && localTeam !== -1 && localSide === -1)
    return `${score} · YOU'RE NEXT UP`;
  if (world.phase === "serve")
    return localSide !== -1 && world.server === localSide
      ? `${score} · YOUR SERVE`
      : `${score} · SERVE`;
  if (
    world.phase !== "dead" ||
    !scoreWorld ||
    scoreWorld.pointCounter !== world.pointCounter ||
    scoreWorld.lastFault === -1 ||
    localSide === -1
  )
    return score;
  if (scoreWorld.lastFault !== localSide) return `${score} · POINT!`;
  return kings ? `${score} · OFF YOU GO` : `${score} · MISSED`;
}

function results(
  view: View,
  viewer: Viewer,
  outcome: View | null,
  format: Format,
  sides: Side[],
  teamName: (team: number) => string,
): Model["result"] {
  const scoreWorld = outcome?.world;
  if (view.stage !== "over" || outcome?.stage !== "over" || !scoreWorld)
    return null;
  const kings = format === "2v2v2";
  const winner = sides.find((side) => side.id === outcome.winner);
  const team = winner && sides.filter((side) => side.team === winner.team);
  const order = [...Array(teamsIn(format)).keys()].sort(
    (a, b) =>
      (sides.find((side) => side.team === b)?.score ?? 0) -
      (sides.find((side) => side.team === a)?.score ?? 0),
  );
  const scoreLine = kings
    ? order
        .map((each) => `${teamName(each)} ${scoreWorld.points[each] ?? 0}`)
        .join(" · ")
    : `${teamName(0)} ${scoreWorld.score[0]} – ${scoreWorld.score[1]} ${teamName(1)}`;
  const pointsOf = (team: number) =>
    sides.find((side) => side.team === team)?.score ?? 0;
  const rows: ResultRow[] = order.flatMap((each) =>
    sides
      .filter((side) => side.team === each)
      .map((side) => ({
        id: side.id,
        slot: side.slot,
        team: side.team,
        teamName: format === "1v1" ? "" : (TEAM_NAMES[each] ?? ""),
        name: side.name,
        you: side.you,
        bot: side.bot,
        // Teams level on points share a place.
        place:
          1 + order.filter((other) => pointsOf(other) > pointsOf(each)).length,
        points: side.score,
        touches: scoreWorld.blobs[side.slot]?.hits ?? 0,
      })),
  );
  return {
    score: scoreLine,
    rows,
    title: !winner
      ? "MATCH OVER"
      : team!.some((side) => side.you)
        ? "YOU WIN!"
        : `${teamName(winner.team).toUpperCase()} ${team!.length > 1 ? "WIN" : "WINS"}`,
    lines: [
      scoreLine,
      ...sides.map(
        (side) =>
          `${side.name}: ${plural(scoreWorld.blobs[side.slot]?.hits ?? 0, "touch", "touches")}`,
      ),
    ],
    host: viewer.host,
    waiting: viewer.host ? "" : "Waiting for the host to start a rematch",
  };
}

function guide(view: View): boolean {
  const world = view.world;
  return (
    view.stage === "running" &&
    world?.phase === "serve" &&
    world.score[0] + world.score[1] === 0 &&
    world.lastFault === -1
  );
}

function seatFor(view: View, viewer: Viewer) {
  const mine = view.seats.find((seat) => seat.id === viewer.me);
  const seated = !!mine && !mine.watcher;
  const world = view.world;
  const inMatch = view.stage !== "lobby" && !!world;
  const mySlot = world
    ? world.blobs.findIndex((each) => each.id === viewer.me)
    : -1;
  const localSlot = inMatch ? mySlot : -1;
  const riding = view.stage === "running" && localSlot !== -1;
  const shared = view.settings.display || view.play.display;
  const screen: Model["screen"] = !inMatch
    ? "lobby"
    : shared && !viewer.display && localSlot !== -1
      ? "controller"
      : "play";

  const askName = !seated && !viewer.display && !viewer.solo && !mine;
  return {
    seat: { screen, askName, seated, riding, localSlot },
    mine,
    inMatch,
  };
}

function spectatorNote(
  view: View,
  viewer: Viewer,
  inMatch: boolean,
  localSlot: number,
  seated: boolean,
  mine: View["seats"][number] | undefined,
): string {
  let note = "";
  if (inMatch && !viewer.display && localSlot === -1 && view.stage !== "over")
    note = seated
      ? "You play in the next match"
      : mine
        ? "Watching"
        : "Pick a name to play in the next match";

  return note;
}

function teamNames(
  world: View["world"],
  sides: Side[],
  kings: boolean,
  teamName: (team: number) => string,
) {
  const benchTeam =
    world && kings ? 3 - world.onCourt[0] - world.onCourt[1] : -1;
  const names =
    sides.length < 2 || !world
      ? undefined
      : kings
        ? [
            teamName(world.onCourt[0]),
            teamName(world.onCourt[1]),
            teamName(benchTeam),
          ]
        : [teamName(0), teamName(1)];

  return names;
}

export function present(
  view: View,
  viewer: Viewer,
  outcome: View | null = view,
): Model {
  const seats = view.seats.filter((seat) => !seat.watcher);
  const { seat, mine, inMatch } = seatFor(view, viewer);
  const { localSlot, seated } = seat;
  const world = view.world;
  const format = inMatch ? view.play.format : view.settings.format,
    kings = format === "2v2v2";
  const sides =
    inMatch && world ? identifySides(view, viewer, world, outcome, format) : [];
  /** A team's label by team: its players' names. */
  const teamName = (team: number) =>
    teamLabel(
      sides.filter((each) => each.team === team).map((each) => each.name),
    );
  const localSide: 0 | 1 | -1 =
    localSlot === -1
      ? -1
      : (sides.find((each) => each.slot === localSlot)?.side ?? -1);
  const localTeam = localSlot === -1 ? -1 : teamOfSlot(localSlot, format);
  const names = teamNames(world, sides, kings, teamName);
  const status =
    world && inMatch
      ? matchStatus(world, outcome, kings, localTeam, localSide)
      : "";
  const note = spectatorNote(view, viewer, inMatch, localSlot, seated, mine);
  const result = names
    ? results(view, viewer, outcome, format, sides, teamName)
    : null;
  const scoring = inMatch ? view.play.scoring : view.settings.scoring;
  return {
    ...seat,
    localSide,
    controlsVisible: guide(view),
    guideKey: view.matchId,
    lobby: lobbyOf(view, viewer, seats),
    sides,
    names,
    tags: world
      ? world.blobs.map(
          (each) =>
            view.roster.find((entrant) => entrant.id === each.id)?.name ?? "",
        )
      : [],
    scoringName:
      SCORING_CHOICES.find((choice) => choice.id === scoring)?.title ?? "",
    status,
    note,
    result,
  };
}
