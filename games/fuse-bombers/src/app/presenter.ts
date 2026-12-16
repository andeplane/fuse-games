import { MIN_PLAYERS, type TickEvent } from "../engine/index.js";
import { CAPACITY, entrant, type View } from "../online/game.js";
import { css, playerColor } from "../render/palette.js";
import type { PlayerLook } from "../render/round-scene.js";
import { matchResult, type Result } from "./result-report.js";
import * as screens from "./screens.js";

/**
 * What an online room's page shows, decided from one frame: the lobby's roster and buttons, or the round's overlay
 * (badges, countdown, a round's results), the finished match's result and how the scene draws each gunship. Pure, so it is unit-tested;
 * `online.ts` only puts it on the page.
 */
export interface Viewer {
  me: string;
  /** This page runs the room (its creator or stand-in, or a solo match). */
  host: boolean;
  hostPresent: boolean; // the room's creator is here
  touch: boolean; // touch pads rather than keys
  /** This page is the shared TV (`?display=1`): it shows every gunship and never takes a seat. */
  display: boolean;
  /** A shared room that, as far as this page knows, has no TV open yet ("Waiting for a display"). */
  tvWaiting: boolean;
}
/** A phone that is a controller for the shared TV: who it flies, how that gunship (or its ghost) is, and the round's
 * word (the countdown, GO!, who won). */
export interface Controller {
  name: string;
  tag: string;
  color: string;
  hp: number; // 0–1 of the gunship's
  state: "flying" | "ghost" | "out";
  loaded: boolean; // the launcher, or the ghost's bomb
  reload: number; // 0–1 of the reload done
  wins: string;
  line: string;
  actions: boolean; // REMATCH and BACK TO LOBBY: the host's, once the match is over
}
/** What `present` decides; `online.ts` puts it on the page. */
export type Model = ReturnType<typeof present>;

/** Log ticks (of 50 ms) a second, and how long GO! stays up once the round flies. */
const LOG_HZ = 20;
const GO_TICKS = 14;
const LATE = "YOU FLY FROM THE NEXT ROUND";
/** Names are what players typed, and screens.ts builds markup: as HTML text. */
export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type World = NonNullable<View["world"]>;
type RoomSeat = View["seats"][number];

function seatStatus(seat: RoomSeat, viewer: Viewer) {
  if (seat.id === viewer.me) return "YOU";
  if (seat.bot) return "BOT";
  return seat.connected ? `P${seat.slot + 1}` : "OFFLINE";
}

function roomSeats(view: View, viewer: Viewer) {
  const players = view.seats.filter((seat) => !seat.watcher);
  const mine = view.seats.find((seat) => seat.id === viewer.me);
  const members = players.map((seat) => ({
    id: seat.id,
    slot: seat.slot,
    name: seat.name,
    color: css(playerColor(seat.slot)),
    status: seatStatus(seat, viewer),
    removable: viewer.host && seat.bot,
  }));
  const index = view.ships.indexOf(viewer.me);
  const follow = index < 0 ? undefined : index;
  // The round's gunships, by castle id, coloured by their room seat.
  const looks = view.ships.map((id, ship): PlayerLook => {
    const seat = view.seats.find((each) => each.id === id);
    return {
      name: seat?.name ?? "GONE",
      color: playerColor(seat?.slot ?? ship),
      tag: ship === follow ? "YOU" : seat?.bot ? "BOT" : "",
      ...(ship === follow
        ? { prompt: viewer.touch ? "TAP FIRE" : "PRESS SPACE" }
        : {}),
    };
  });
  return { players, mine, members, follow, looks };
}
function matchInfo(
  view: View,
  looks: PlayerLook[],
  world: World,
): screens.MatchInfo {
  return {
    seats: looks.map((look, slot) => ({
      ...look,
      name: escapeHtml(look.name),
      tag: look.tag ?? "",
      slot,
      device: undefined,
      difficulty: view.play.difficulty,
    })),
    view: world,
    match: {
      config: { seed: 0, playerCount: looks.length },
      winsToWin: view.play.wins,
      wins: view.ships.map((id) => view.wins[id] ?? 0),
      history: [],
      winner: null,
    },
  };
}
function roomResult(view: View, viewer: Viewer, world: World) {
  // Whoever flew the last round, then anybody else with a crown: a winner who left keeps their line.
  const ids = [
    ...view.ships,
    ...Object.keys(view.wins).filter((id) => !view.ships.includes(id)),
  ];
  return matchResult(
    ids.map((id, at) => {
      const seat = view.seats.find((each) => each.id === id);
      return {
        id,
        slot: seat?.slot ?? at,
        name: seat?.name ?? "GONE",
        tag: "",
        you: id === viewer.me,
        bot: !!seat?.bot,
        wins: view.wins[id] ?? 0,
        stats: world.castles[view.ships.indexOf(id)]?.stats,
      };
    }),
    view.winner || null,
    {
      rounds: view.results.length,
      target: view.play.wins,
      host: viewer.host,
    },
  );
}
function runningStatus(
  left: number,
  world: World,
  name: (ship: number) => string,
) {
  let line = "",
    overlay = "";

  const count = left > 0 ? String(Math.ceil(left / LOG_HZ)) : "GO!";
  if (left > -GO_TICKS) overlay += screens.countdownHtml((line = count));
  const won = world.result?.winner;
  if (world.result) line = won == null ? "DRAW!" : `${name(won)} WINS`;

  return { line, overlay };
}

function roomScreen(
  view: View,
  viewer: Viewer,
  looks: PlayerLook[],
  pad: boolean,
) {
  const world = view.world;
  const name = (ship: number | null | undefined) =>
    looks[ship ?? -1]?.name.toUpperCase() ?? "GONE";
  let line = "";
  let screen: "lobby" | "countdown" | "playing" | "controller" | View["stage"] =
      "lobby",
    overlay = "",
    result: Result | null = null;
  if (view.stage === "lobby" || !world)
    return { screen, overlay, result, line };
  const info = matchInfo(view, looks, world);
  const ship = (id = "") => (id ? view.ships.indexOf(id) : null);
  const left = view.startAt - view.logTick,
    next = Math.max(1, Math.ceil((view.resumeAt - view.logTick) / LOG_HZ));
  overlay = screens.hudHtml(info);
  if (view.stage === "running") {
    screen = left > 0 ? "countdown" : "playing";
    const status = runningStatus(left, world, name);
    line = status.line;
    overlay += status.overlay;
  } else if (view.stage === "between") {
    screen = "between";
    const winner = ship(view.results.at(-1)?.winner);
    const text = `FIRST TO ${view.play.wins} WINS · NEXT ROUND IN ${next}`;
    overlay += screens.roomResultsHtml(info, winner, text);
    line = `${winner == null ? "DRAW!" : `${name(winner)} WINS THE ROUND`} · NEXT IN ${next}`;
  } else {
    screen = view.stage;
    const winner = ship(view.winner);
    result = roomResult(view, viewer, world);
    line = `${winner == null ? "NO WINNER" : `${name(winner)} WINS THE MATCH`}${viewer.host ? "" : " · WAITING FOR THE HOST"}`;
  }
  if (pad) screen = "controller";

  return { screen, overlay, result, line };
}
function controllerLine(
  state: Controller["state"],
  running: boolean,
  world: World,
  line: string,
) {
  return state === "out" && running && !world.result
    ? LATE
    : line ||
        (state === "ghost" ? "GHOST: DROP BOMBS" : state === "out" ? LATE : "");
}
function padState(
  view: View,
  world: World,
  {
    viewer,
    mine,
    follow,
    line,
  }: {
    viewer: Viewer;
    mine: View["seats"][number];
    follow: number | undefined;
    line: string;
  },
): Controller {
  const running = view.stage === "running";
  const castle = world.castles[follow ?? -1];
  const ghost = world.ghosts.find((g) => g.owner === follow);
  const unit = castle?.alive ? castle : ghost;
  const state = castle?.alive ? "flying" : ghost ? "ghost" : "out";
  return {
    name: mine.name,
    tag: `P${mine.slot + 1}`,
    color: css(playerColor(mine.slot)),
    hp: castle ? Math.max(0, Math.min(1, castle.hp / castle.maxHp)) : 0,
    state,
    loaded:
      !!unit &&
      unit.reloadTicks === 0 &&
      !(unit === castle && castle.volleyLeft),
    reload: unit
      ? 1 - unit.reloadTicks / Math.max(1, unit.reloadTotalTicks)
      : 0,
    wins: `${view.wins[mine.id] ?? 0} / ${view.play.wins}`,
    // A seat that joined mid-round flies from the next one: a countdown would promise it a gunship.
    line: controllerLine(state, running, world, line),
    actions: view.stage === "over" && viewer.host,
  };
}

function seatNotes({
  viewer,
  tv,
  lobby,
  mine,
  running,
  follow,
  few,
  shared,
}: {
  viewer: Viewer;
  tv: boolean;
  lobby: boolean;
  mine: View["seats"][number] | undefined;
  running: boolean;
  follow: number | undefined;
  few: boolean;
  shared: boolean;
}) {
  const notes: [boolean, string][] = [
    [!viewer.hostPresent, "The host left: the room plays on without them"],
    [tv && lobby, "Scan the code with your phone to join"],
    [!mine && !tv, "Pick a name to take a seat"],
    [running && !!mine?.watcher, "Watching"],
    [running && follow === undefined && !tv, "You fly from the next round"],
    [lobby && !viewer.host, "Waiting for the host to start"],
    [lobby && few, "Two gunships start: invite a friend or add a bot"],
    [
      lobby && shared && viewer.host && !tv && viewer.tvWaiting,
      "Shared TV: open the TV screen, then everyone joins on their phone",
    ],
  ];

  return notes;
}

function controllerSeat(
  view: View,
  viewer: Viewer,
  mine: View["seats"][number] | undefined,
) {
  // On a shared TV every seated phone is a controller from the first countdown on.
  const shared = view.settings.display || view.play.display;
  const pad = shared && !viewer.display && !!mine && !mine.watcher;

  return { shared, pad };
}

export function present(view: View, viewer: Viewer) {
  const { players, mine, members, follow, looks } = roomSeats(view, viewer);
  const world = view.world;
  const running = view.stage === "running" && world !== null;
  const { shared, pad } = controllerSeat(view, viewer, mine);
  // A fallen gunship flies on as a ghost.
  const flying = running && follow !== undefined && !world.result;

  const { screen, overlay, result, line } = roomScreen(
    view,
    viewer,
    looks,
    pad,
  );
  const few = players.filter(entrant).length < MIN_PLAYERS, // START counts who would fly, as the engine does
    tv = viewer.display,
    lobby = screen === "lobby";
  const notes = seatNotes({
    viewer,
    tv,
    lobby,
    mine,
    running,
    follow,
    few,
    shared,
  });
  let controller: Controller | null = null;
  if (screen === "controller" && world && mine) {
    controller = padState(view, world, { viewer, mine, follow, line });
  }
  // A controller's panel says all there is to say: no second line, no room for one above its pads.
  const note = controller ? "" : (notes.find(([when]) => when)?.[1] ?? "");
  return {
    screen,
    askName: !mine && !tv,
    members,
    // This device's own seat: what a move to another open seat is asked with.
    own:
      mine && !mine.watcher ? { name: mine.name, slot: mine.slot } : undefined,
    host: viewer.host,
    canAddBot: viewer.host && players.length < CAPACITY,
    canStart: viewer.host && !few,
    note,
    controller,
    overlay, // over the round (screens.ts)
    result, // the finished match, for the shared results screen (result-report.ts)
    looks, // how the scene draws each gunship, by castle id; `follow` is this device's
    follow,
    flying, // this device flies its gunship (or ghost) in the running round
  };
}

/** What a room status line means for this page: a dead end shown as a card, a link being retried, a shared room
 * still without its TV, or nothing. */
export type Trouble = "full" | "desync" | "fatal" | "retry" | "display" | "";
const RETRY = /retrying|interrupted|recovering|waiting for the game|could not/i;
const FATAL = /reload this page|replaced|start a new room|room ended/i;
export function trouble(text: string): Trouble {
  if (/^room full\b/i.test(text)) return "full"; // the service closed a full room to us
  if (/out of sync/i.test(text)) return "desync";
  if (/waiting for a display/i.test(text)) return "display";
  return RETRY.test(text) ? "retry" : FATAL.test(text) ? "fatal" : "";
}

/** How long a controller vibrates (ms) for `event`, when it hurt `ship` (this phone's gunship): 0 for anything else. */
export function buzz(event: TickEvent, ship: number | undefined): number {
  if (ship === undefined) return 0;
  if (event.type === "castle-destroyed" && event.castleId === ship) return 300;
  if (event.type === "hit" && event.castleId === ship)
    return event.shielded ? 20 : 60;
  return 0;
}
