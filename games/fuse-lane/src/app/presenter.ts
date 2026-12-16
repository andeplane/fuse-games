import { type FuseLaneView, type FuseLanePlayerView } from "../game/game.js";
import { END_WEEK, READY, WALK } from "../game/rules.js";
import {
  type HandoffModel,
  type ScreenModel,
  type Viewer,
} from "./screen-model.js";
import { boardModel } from "./board-model.js";
import { briefingFor, resultFor, scoreRows } from "./match-scores.js";
import { colorOf } from "./labels.js";
import { panelFor } from "./places.js";
import { tips } from "./tips.js";
import { hud } from "./player-hud.js";
import { lobby, tvClock, waitingFor } from "./room-status.js";
export {
  type Viewer,
  type Card,
  type Section,
  type PanelModel,
  type GoalBar,
  type HudModel,
  type BoardPlayer,
  type BoardPlace,
  type Ticker,
  type BriefingModel,
  type ScoreRow,
  type HandoffModel,
  type ResultRow,
  type ResultModel,
  type LobbyModel,
  type ScreenModel,
} from "./screen-model.js";
export { COLORS, colorOf, money, goalBars, listNames } from "./labels.js";
export { toastTracker } from "./player-hud.js";
export { panelFor } from "./places.js";
export { replayAt, boardModel } from "./board-model.js";
export { sparkline } from "./market-news.js";

/** Local games switch perspective to the person whose turn is active. */
function activeViewer(
  view: FuseLaneView,
  viewer: Viewer,
  people: FuseLanePlayerView[],
): Viewer {
  if (!viewer.local) return viewer;
  return {
    ...viewer,
    me: view.current || (people.length === 1 ? people[0]!.id : ""),
  };
}
function playerPerspective(view: FuseLaneView, viewer: Viewer) {
  const players = view.players;
  const people = players.filter((player) => !player.bot);
  const humans = people.length;
  viewer = activeViewer(view, viewer, people);
  const you = players.find((player) => player.id === viewer.me);
  const sharedDevice = viewer.local === true && humans > 1;
  const seated = you !== undefined && !viewer.display;
  const playing = view.phase === "running";
  const inWeek = playing && view.part === "week";
  const { layout, tvHost } = roomLayout(view, viewer, seated);
  const me = seated ? you.state : undefined;
  return {
    players,
    humans,
    viewer,
    you,
    sharedDevice,
    seated,
    inWeek,
    tvHost,
    layout,
    me,
  };
}
function nextTurn(
  view: FuseLaneView,
  viewer: Viewer,
  you: FuseLanePlayerView | undefined,
): HandoffModel | undefined {
  if (
    view.phase === "running" &&
    view.part === "handoff" &&
    you &&
    viewer.local
  ) {
    const index = view.order.indexOf(you.id);
    return {
      id: you.id,
      name: you.name,
      color: colorOf(you.slot),
      avatar: you.avatarId,
      week: view.week,
      step: `Turn ${index + 1} of ${view.order.length}`,
    };
  }
}
function heading(
  view: FuseLaneView,
  briefing: ScreenModel["briefing"],
  inWeek: boolean,
): string {
  return view.phase === "lobby"
    ? "PICK YOUR GOALS"
    : briefing
      ? `MONDAY · WEEK ${view.week}`
      : inWeek
        ? `WEEK ${view.week}`
        : "";
}
export function present(view: FuseLaneView, device: Viewer): ScreenModel {
  const context = playerPerspective(view, device);
  const {
    players,
    humans,
    viewer,
    you,
    sharedDevice,
    seated,
    inWeek,
    tvHost,
    layout,
    me,
  } = context;
  const board = boardModel(view, viewer);
  const scores = scoreRows(view, viewer);
  const briefing = briefingFor(view, viewer, me, sharedDevice);
  const result = resultFor(view, viewer, humans, seated);
  const handoff = nextTurn(view, viewer, you);
  const { toast, tip, showHud, canAct, panel, suggestions } = playerOptions(
    view,
    context,
  );
  return {
    screen: screenFor(view.phase),
    layout,
    seated,
    askName: !seated && !viewer.display && !tvHost && viewer.me !== "",
    ...(showHud ? { hud: hud(view, you!, sharedDevice, suggestions) } : {}),
    ...(handoff ? { handoff } : {}),
    board,
    ...(panel ? { panel } : {}),
    ...(briefing ? { briefing } : {}),
    scores,
    ...(result ? { result } : {}),
    lobby: lobby(view, viewer),
    ...(toast ? { toast } : {}),
    ...(tip ? { tip } : {}),
    ...commands(view, context, { canAct, handoff, briefing }),
    ...waitingFor(view, viewer, players, me),
    ...(layout === "tv" && inWeek ? { tv: tvClock(view, players) } : {}),
    headline: heading(view, briefing, inWeek),
  };
}
function roomLayout(view: FuseLaneView, viewer: Viewer, seated: boolean) {
  // A Shared TV room's host who took no seat: once the match runs its screen is the TV, and it keeps the host's
  // buttons. In the lobby it is a device like any other and may still take a seat.
  const tvHost =
    viewer.shared &&
    viewer.host &&
    !viewer.local &&
    !seated &&
    view.phase !== "lobby";
  const layout: ScreenModel["layout"] =
    viewer.display || tvHost
      ? "tv"
      : viewer.shared && seated
        ? "controller"
        : "board";
  return { layout, tvHost };
}

function playerOptions(
  view: FuseLaneView,
  { me, you, inWeek, seated, players }: ReturnType<typeof playerPerspective>,
) {
  const toast = me
    ? { owner: you!.id, n: me.msgN, text: me.msg, bad: me.msgBad }
    : undefined;
  const canAct = inWeek && me !== undefined && !me.done;
  const panel =
    seated && canAct && you ? panelFor(view, you, players) : undefined;
  // The screen hides it while a place's panel is open; closed, it shows again outside that place.
  const showHud = me !== undefined && view.part !== "handoff";
  const suggestions = showHud ? tips(view, you!.id) : [];
  const tip = canAct && me.dest < 0 ? suggestions[0] : undefined;
  return { toast, tip, showHud, canAct, panel, suggestions };
}

function commands(
  view: FuseLaneView,
  { viewer, me }: ReturnType<typeof playerPerspective>,
  {
    canAct,
    handoff,
    briefing,
  }: {
    canAct: boolean;
    handoff: HandoffModel | undefined;
    briefing: ScreenModel["briefing"];
  },
) {
  return {
    canEndWeek: canAct,
    ...(canAct
      ? {
          endWeekEntry: [END_WEEK, view.week],
          walk: (place: number) => [WALK, view.week, place],
        }
      : {}),
    ...(handoff
      ? { readyEntry: [READY, view.week, view.turn] }
      : briefing && (viewer.local ? !briefing.ready : me && !me.ready)
        ? { readyEntry: [READY, view.week] }
        : {}),
  };
}
function screenFor(phase: FuseLaneView["phase"]): ScreenModel["screen"] {
  if (phase === "lobby") return "lobby";
  return phase === "over" ? "over" : "game";
}
