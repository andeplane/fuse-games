import { CAPACITY, MIN_RIDERS } from "../basics.js";
import type { Reason } from "../engine/index.js";
import {
  BREAK_STEPS,
  STEPS_PER_SECOND,
  secondsLeft,
} from "../engine/view-kit.js";
import type { View } from "../online/game.js";

/**
 * What the page shows, decided from one frame: the screen (lobby, the deck, or a phone controller for a shared
 * screen), the lobby's roster, choices and buttons, the riders, the line a controller reads and the match result.
 * Pure, so the decisions are unit-tested; `main.ts` only puts them on the page.
 */
export interface Viewer {
  me: string;
  host: boolean;
  solo: boolean;
  /** This page is the shared TV: it shows the deck and never plays. */
  display: boolean;
}

/** The lobby's choices. A room may hold other values (a link or the dev hook set them); then none is lit. */
export const HIT_CHOICES = [
  { value: 2, title: "2" },
  { value: 3, title: "3" },
  { value: 4, title: "4" },
  { value: 5, title: "5" },
] as const;
/** A round's length; 0 is endless, played until one rider is left. */
export const TIME_CHOICES = [
  { value: 60, title: "1 MIN" },
  { value: 120, title: "2 MIN" },
  { value: 180, title: "3 MIN" },
  { value: 300, title: "5 MIN" },
  { value: 0, title: "ENDLESS" },
] as const;
export const PACE_CHOICES = [
  { value: 0, title: "CHILL" },
  { value: 1, title: "STANDARD" },
  { value: 2, title: "FRANTIC" },
] as const;
export const TARGET_CHOICES = [
  { value: 1, title: "1" },
  { value: 2, title: "2" },
  { value: 3, title: "3" },
  { value: 5, title: "5" },
] as const;
export const ON_OFF_CHOICES = [
  { value: true, title: "ON" },
  { value: false, title: "OFF" },
] as const;
export const RECOVER_CHOICES = ON_OFF_CHOICES;
export const BOT_CHOICES = [
  { value: 0, title: "EASY" },
  { value: 1, title: "NORMAL" },
  { value: 2, title: "HARD" },
] as const;

/** One rider of the match. */
export interface RiderLine {
  id: string;
  slot: number;
  name: string;
  you: boolean;
  bot: boolean;
  /** The seat is gone or its device is not connected. */
  away: boolean;
  wins: number;
  out: boolean;
}
export interface Model {
  screen: "lobby" | "play" | "controller";
  askName: boolean;
  seated: boolean;
  /** This device has a rider in the match being played: its controls are live. */
  riding: boolean;
  /** This device's rider slot in the match, or −1. */
  localSlot: number;
  /** The control guide shows for a match's first countdown; `guideKey` names that match. */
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
    editable: boolean;
    note: string;
    /** A bot is seated: the level choice matters. */
    hasBot: boolean;
  };
  /** The match's riders in lane order. */
  riders: RiderLine[];
  /** Each rider's name by slot, for the tags over their heads and the cards. */
  names: readonly string[];
  /** One line for a phone controller: hits left, a round's call, the result. */
  status: string;
  /** A line under the deck for a device that is not playing. */
  note: string;
  result: {
    title: string;
    lines: string[];
    /** The standings, best first: riders level on round wins share a place. */
    rows: {
      id: string;
      slot: number;
      name: string;
      you: boolean;
      bot: boolean;
      place: number;
      wins: number;
      dodges: number;
      hits: number;
    }[];
    /** The round wins the match was played to. */
    target: number;
    host: boolean;
    waiting: string;
  } | null;
}

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;
/** Names as one phrase: "A", "A & B" or "A, B & C". */
export const listNames = (names: readonly string[]): string =>
  names.length > 2
    ? `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`
    : names.join(" & ");

function audience(view: View, viewer: Viewer) {
  const seats = view.seats.filter((seat) => !seat.watcher);
  const mine = view.seats.find((seat) => seat.id === viewer.me);
  const seated = !!mine && !mine.watcher;
  const world = view.world;
  const inMatch = view.stage !== "lobby" && !!world;
  const localSlot =
    inMatch && world
      ? world.riders.findIndex((each) => each.id === viewer.me)
      : -1;
  const riding = view.stage === "running" && localSlot !== -1;
  const shared = view.settings.display || view.play.display;
  const screen: Model["screen"] = !inMatch
    ? "lobby"
    : shared && !viewer.display && localSlot !== -1
      ? "controller"
      : "play";

  return { seats, mine, seated, inMatch, localSlot, riding, screen };
}
type Audience = ReturnType<typeof audience>;
function riderLines(view: View, viewer: Viewer, { inMatch }: Audience) {
  const { world } = view;
  const riders: RiderLine[] =
    inMatch && world
      ? view.roster.map((entrant) => {
          const seat = view.seats.find((each) => each.id === entrant.id);
          const rider = world.riders[entrant.slot];
          return {
            id: entrant.id,
            slot: entrant.slot,
            name: entrant.name,
            you: entrant.id === viewer.me,
            bot: entrant.bot,
            away: !entrant.bot && (!seat || seat.away || !seat.connected),
            wins: rider?.wins ?? 0,
            out: rider?.out ?? false,
          };
        })
      : [];
  return riders;
}

function matchStatus(winners: readonly number[], slot: number) {
  if (!winners.includes(slot)) return "YOU LOSE";
  return winners.length > 1 ? "A DRAW!" : "YOU WIN!";
}
function roundStatus(winners: readonly number[], slot: number) {
  if (!winners.includes(slot)) return "ROUND LOST";
  return winners.length > 1 ? "ROUND DRAWN" : "ROUND WON!";
}
function statusOf(view: View, { localSlot, inMatch }: Audience) {
  const { world } = view;
  if (!world || !inMatch) return "";
  const me = world.riders[localSlot];
  if (view.stage === "over" || world.phase === "over")
    return me ? matchStatus(world.winners, localSlot) : "MATCH OVER";
  if (!me) return `ROUND ${world.round}`;
  if (world.phase === "ready") return `ROUND ${world.round} · GET READY`;
  if (world.phase === "break") return roundStatus(world.lastWinners, localSlot);
  if (me.out) return "KNOCKED OFF";
  const left = world.maxHits - me.hits;
  // An endless round counts up: there is no clock to run out.
  const seconds = world.endless
    ? Math.floor(world.elapsed / STEPS_PER_SECOND)
    : secondsLeft(world.clock);
  return `${plural(left, "HIT", "HITS")} LEFT · ${seconds} S`;
}
function watcherNote(
  view: View,
  viewer: Viewer,
  { inMatch, localSlot, mine, seated }: Audience,
) {
  let note = "";
  if (inMatch && !viewer.display && localSlot === -1 && view.stage !== "over")
    note = seated
      ? "You ride in the next match"
      : mine
        ? "Watching"
        : "Pick a name to ride in the next match";

  return note;
}
function resultOf(
  view: View,
  viewer: Viewer,
  riders: RiderLine[],
): Model["result"] {
  const { world } = view;
  if (view.stage !== "over" || !world || !riders.length) return null;
  const winners = riders.filter((rider) => view.winners.includes(rider.id));
  const youWon = winners.some((rider) => rider.you);
  const title = !winners.length
    ? "MATCH OVER"
    : winners.length > 1
      ? youWon
        ? "A DRAW: YOU SHARE IT!"
        : `A DRAW: ${listNames(winners.map((rider) => rider.name)).toUpperCase()}`
      : youWon
        ? "YOU WIN!"
        : `${winners[0]!.name.toUpperCase()} WINS`;
  const ranked = [...riders].sort((a, b) => b.wins - a.wins || a.slot - b.slot);
  return {
    title,
    lines: ranked.map((rider) => {
      const stats = world.riders[rider.slot];
      return `${rider.name}: ${plural(rider.wins, "round", "rounds")} · ${stats?.dodges ?? 0} dodged · ${plural(stats?.taken ?? 0, "hit", "hits")}`;
    }),
    rows: ranked.map((rider) => {
      const stats = world.riders[rider.slot];
      return {
        id: rider.id,
        slot: rider.slot,
        name: rider.name,
        you: rider.you,
        bot: rider.bot,
        place: 1 + riders.filter((other) => other.wins > rider.wins).length,
        wins: rider.wins,
        dodges: stats?.dodges ?? 0,
        hits: stats?.taken ?? 0,
      };
    }),
    target: world.target,
    host: viewer.host,
    waiting: viewer.host ? "" : "Waiting for the host to start a rematch",
  };
}
function lobbyOf(
  view: View,
  viewer: Viewer,
  { seats }: Audience,
): Model["lobby"] {
  const lobbyNote = !seats.length
    ? "Pick a name to take a seat"
    : viewer.host
      ? seats.length < MIN_RIDERS
        ? viewer.solo
          ? "Add an AI opponent to start."
          : "A match needs two riders. Invite a friend or add AI."
        : view.settings.display
          ? "Shared screen: open the TV screen, then every rider uses a phone"
          : ""
      : "Waiting for the host to start";
  return {
    members: seats.map((seat) => ({
      id: seat.id,
      name: seat.name,
      slot: seat.slot,
      bot: seat.bot,
      connected: seat.connected || seat.bot,
      you: seat.id === viewer.me,
    })),
    watchers: view.seats.length - seats.length,
    canAddBot: viewer.host && seats.length < CAPACITY,
    removable: viewer.host ? seats.filter((s) => s.bot).map((s) => s.id) : [],
    showStart: viewer.host,
    canStart: seats.length >= MIN_RIDERS,
    editable: viewer.host,
    note: lobbyNote,
    hasBot: seats.some((seat) => seat.bot),
  };
}
export function present(view: View, viewer: Viewer): Model {
  const crowd = audience(view, viewer);
  const { screen, seated, mine, riding, localSlot } = crowd;
  const { world } = view;
  const riders = riderLines(view, viewer, crowd);
  return {
    screen,
    askName: !seated && !viewer.display && !viewer.solo && !mine,
    seated,
    riding,
    localSlot,
    controlsVisible:
      view.stage === "running" && world?.phase === "ready" && world.round === 1,
    guideKey: view.matchId,
    lobby: lobbyOf(view, viewer, crowd),
    riders,
    names: world
      ? world.riders.map(
          (each) =>
            view.roster.find((entrant) => entrant.id === each.id)?.name ?? "",
        )
      : [],
    status: statusOf(view, crowd),
    note: watcherNote(view, viewer, crowd),
    result: resultOf(view, viewer, riders),
  };
}

/** One round as the metrics report it: nothing here names a player or a room. */
export interface RoundReport {
  round: number;
  reason: Reason;
  /** This device's rider took the round, alone or shared. */
  won: boolean;
  riders: number;
  /** Seconds the round was given, and hits a rider could take. */
  seconds: number;
  hits: number;
}

/** A round is counted this far into its break, in steps: past any rollback of the round's end. */
export const ROUND_SETTLE_STEPS = 60;

/**
 * Finds the rounds a device should report, once each: only rounds its own rider played, counted once the break
 * after them has run `ROUND_SETTLE_STEPS`, so a predicted ending that a rollback takes back is never reported. A page
 * that first sees a match part-way through reports only the rounds that end after that, so a reload counts none twice.
 */
export function createRoundWatch(): (view: View, me: string) => RoundReport[] {
  let match = "",
    counted = 0;
  return (view, me) => {
    const world = view.world;
    if (!world || view.stage === "lobby" || !view.matchId) return [];
    if (view.matchId !== match) {
      match = view.matchId;
      // A page that loads into a match under way (a reload, a late join) reports only the rounds that end from
      // now on: the ones before were reported by the page that saw them end.
      const ended = world.phase === "break" || world.phase === "over";
      counted = ended ? world.round : world.round - 1;
    }
    if (world.round <= counted) return [];
    const settled =
      world.phase === "over" ||
      (world.phase === "break" &&
        world.remaining <= BREAK_STEPS - ROUND_SETTLE_STEPS);
    if (!settled) return [];
    counted = world.round;
    const slot = world.riders.findIndex((rider) => rider.id === me);
    if (slot === -1) return [];
    return [
      {
        round: world.round,
        reason: world.lastReason,
        won: world.lastWinners.includes(slot),
        riders: world.riders.length,
        seconds: view.play.seconds,
        hits: view.play.hits,
      },
    ];
  };
}
