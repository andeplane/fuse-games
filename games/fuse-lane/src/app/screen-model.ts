import { type RosterMember } from "fuse-ui";
import { type ChecklistModel } from "./checklist.js";
import { type Tip } from "./tips.js";

/**
 * What the Fuse Lane screen shows, as a pure function of the view and who this device is. The screen renders from
 * the view every frame, never from events: a rollback can change a purchase or a hire after it was shown.
 */
export interface Viewer {
  /** This device's member id ("solo" alone, "" before the room service admitted it). */
  me: string;
  host: boolean;
  solo: boolean;
  /** The shared screen (`?display=1`): it shows the board and never plays. */
  display: boolean;
  /** The room is one shared screen with phones as controllers. */
  shared: boolean;
  /**
   * A match on this device (solo or hot-seat): `me` follows whoever's turn it is, Monday's READY is everyone's, and
   * private news shows only on its owner's turn when several people share the device.
   */
  local?: boolean;
}

export interface Card {
  key: string;
  title: string;
  detail: string;
  /** "$120", "+$64" or "". */
  price: string;
  /** "6h" or "". */
  hours: string;
  /** An art id, drawn with its placeholder when the file is missing. */
  icon: string;
  /** The play entry body this card logs, without seq and tick. */
  entry?: unknown[];
  enabled: boolean;
  /** Why it is disabled, or a status ("Owned", "Held by Ada"). */
  note: string;
}

export interface Section {
  title: string;
  cards: Card[];
  /** A line above the cards. */
  info?: string;
  items?: { name: string; icon: string }[];
}

export interface PanelModel {
  place: number;
  name: string;
  greeting: string;
  keeper: string;
  sections: Section[];
}

export interface GoalBar {
  name: string;
  icon: string;
  value: number;
  goal: number;
  met: boolean;
}

export interface HudModel {
  week: number;
  hoursUsed: number;
  hoursLeft: number;
  /** Hours used, 0..1, for the ring. */
  ring: number;
  cash: number;
  bank: number;
  seconds: number;
  /** Real time left in the week, 1..0. */
  timer: number;
  goals: GoalBar[];
  done: boolean;
  where: string;
  job: string;
  /** Short life status chips: food, clothes, rent. */
  chips: { label: string; warn: boolean }[];
  /** This week's town event under the clock, or "" (`warn` for a hazard). */
  event: { label: string; warn: boolean };
  /** What to do next, most pressing first (the you panel's Tips). */
  tips: string[];
  /** Whose week this is (hot-seat), and this Monday's private news for them. */
  name: string;
  color: string;
  notices: string[];
}

export interface BoardPlayer {
  id: string;
  name: string;
  color: string;
  avatar: string;
  pos: number;
  dest: number;
  inside: number;
  done: boolean;
  you: boolean;
}

export interface BoardPlace {
  index: number;
  id: string;
  name: string;
  /** Hours to walk there and go in, for this device's player (0 inside or when nobody plays here). */
  hours: number;
  /** This device's player is inside, or walking there. */
  here: boolean;
  dest: boolean;
  /** This device's player works here. */
  work: boolean;
}

export interface Ticker {
  label: string;
  value: string;
  up: boolean | undefined;
}

export interface BriefingModel {
  week: number;
  headlines: string[];
  ticker: Ticker[];
  notices: string[];
  history: number[];
  ready: boolean;
  readyCount: number;
  total: number;
  seconds: number;
}

export interface ScoreRow {
  id: string;
  name: string;
  color: string;
  avatar: string;
  goals: GoalBar[];
  progress: number;
  cash: number;
  hoursLeft: number;
  done: boolean;
  you: boolean;
  present: boolean;
  /** Hot-seat: "Playing", "Up next", "Done" or "". */
  turn: string;
  bot: boolean;
}

export interface HandoffModel {
  id: string;
  name: string;
  color: string;
  avatar: string;
  week: number;
  /** "Turn 2 of 3". */
  step: string;
}

/** One player in the final standings. */
export interface ResultRow {
  id: string;
  slot: number;
  name: string;
  you: boolean;
  bot: boolean;
  /** 1 for a winner; players who tied for the win share it. */
  place: number;
  /** Goal progress in percent. */
  goals: number;
  /** The week every goal was met, or 0. */
  finished: number;
  netWorth: number;
  degrees: number;
  shifts: number;
}

export interface ResultModel {
  title: string;
  weeks: number;
  rows: ResultRow[];
  /** The winner's seat, or -1 when the win is shared. */
  winnerSlot: number;
  /** A match on this device: the bar says PLAY AGAIN and MENU. */
  local: boolean;
  host: boolean;
  waiting: string;
}

export interface LobbyModel {
  members: RosterMember[];
  /** This device's own seat, by its plain name: what a move to another open seat is asked with. */
  own?: { name: string; slot: number };
  canStart: boolean;
  showStart: boolean;
  note: string;
  canAddBot: boolean;
  removable: string[];
  /** The AI level, which the host sets while there are bots. */
  level: number;
  canSetLevel: boolean;
  /** This device's goal picks, and whether it may change them. */
  goals: number[];
  canPickGoals: boolean;
  weekSeconds: number;
  canSetWeek: boolean;
  /** The room is one shared screen with phones as controllers, and whether this device may change that. */
  shared: boolean;
  canShare: boolean;
}

export interface ScreenModel {
  screen: "lobby" | "game" | "over";
  /** A phone in a shared-screen room is a controller: no board, big place buttons. */
  layout: "board" | "controller" | "tv";
  seated: boolean;
  askName: boolean;
  hud?: HudModel;
  board: { players: BoardPlayer[]; places: BoardPlace[] };
  panel?: PanelModel;
  briefing?: BriefingModel;
  handoff?: HandoffModel;
  scores: ScoreRow[];
  result?: ResultModel;
  lobby: LobbyModel;
  /**
   * Your latest message: `n` counts every message you have had, so the screen shows one when it goes up. Present
   * whenever you play, also before your first message, so the screen knows where your count started.
   */
  toast?: { owner: string; n: number; text: string; bad: boolean };
  /** The "Getting started" checklist, which the page adds: it is kept on the device, not in the match. */
  checklist?: ChecklistModel;
  /** The most pressing tip while you are not walking, shown on the board when no panel is open: a tap walks you to its place. */
  tip?: Tip;
  canEndWeek: boolean;
  endWeekEntry?: unknown[];
  readyEntry?: unknown[];
  /** Where a tap on a place sends this player, or nothing when they cannot walk now. */
  walk?: (place: number) => unknown[];
  headline: string;
  /** Online, once your week is over: who the week still waits for. */
  waiting?: string;
  /** The shared screen's clock while a week runs: everyone's week, at once. */
  tv?: { headline: string; seconds: number; timer: number; line: string };
}
