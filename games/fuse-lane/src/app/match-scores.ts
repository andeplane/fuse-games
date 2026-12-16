import { TICKS_PER_SECOND, WEEK_HOURS } from "../game/basics.js";
import { type FuseLanePlayerView, type FuseLaneView } from "../game/game.js";
import { degrees, type PlayerState } from "../game/state.js";
import {
  type BriefingModel,
  type ResultModel,
  type ResultRow,
  type ScoreRow,
  type Viewer,
} from "./screen-model.js";
import { colorOf, goalBars } from "./labels.js";
import { ticker } from "./market-news.js";

function scoreTurn(
  view: FuseLaneView,
  player: FuseLanePlayerView,
): ScoreRow["turn"] {
  if (!view.turns || view.phase !== "running" || view.part === "briefing")
    return "";
  if (player.id === view.current)
    return view.part === "handoff" ? "Up next" : "Playing";
  return player.state.done ? "Done" : "Waiting";
}

export function scoreRows(view: FuseLaneView, viewer: Viewer): ScoreRow[] {
  return view.players.map((player) => ({
    id: player.id,
    slot: player.slot,
    name: player.name,
    color: colorOf(player.slot),
    avatar: player.avatarId,
    goals: goalBars(player),
    progress: player.progress,
    cash: player.liquid,
    hoursLeft: Math.max(0, WEEK_HOURS - Math.round(player.hours)),
    done: player.state.done,
    you: player.id === viewer.me,
    present: player.present,
    bot: player.bot,
    turn: scoreTurn(view, player),
  }));
}

export function briefingFor(
  view: FuseLaneView,
  viewer: Viewer,
  me: PlayerState | undefined,
  sharedDevice: boolean,
): BriefingModel | undefined {
  if (view.phase !== "running" || view.part !== "briefing") return;
  const active = view.players.filter((player) => player.present);
  return {
    week: view.week,
    headlines: view.headlines,
    ticker: ticker(view.economy),
    // Several people on one device: each sees their own news on their own turn, not here.
    notices: me && !sharedDevice ? me.notices : [],
    history: view.economy.history,
    ready: viewer.local
      ? view.players.every((player) => player.bot || player.state.ready)
      : (me?.ready ?? false),
    readyCount: active.filter((player) => player.state.ready).length,
    total: active.length,
    seconds: Math.ceil(view.timerTicks / TICKS_PER_SECOND),
  };
}

interface ResultTitleInputs {
  view: FuseLaneView;
  viewer: Viewer;
  humans: number;
  seated: boolean;
  won: readonly string[];
  byId: ReadonlyMap<string, FuseLanePlayerView>;
}

function resultTitle({
  view,
  viewer,
  humans,
  seated,
  won,
  byId,
}: ResultTitleInputs): string {
  const name = (id: string | undefined) =>
    (id === undefined ? undefined : byId.get(id)?.name) ?? "Someone";
  const winner = won[0];
  if (winner === undefined)
    return `${name(view.winners[0]).toUpperCase()} LEADS AFTER ${view.week} WEEKS`;
  if (viewer.local && (humans > 1 || won.length > 1))
    return `${won.map(name).join(" & ").toUpperCase()} ${won.length > 1 ? "WIN" : "WINS"}`;
  const personalWin = viewer.local
    ? !byId.get(winner)?.bot
    : winner === viewer.me && seated;
  return personalWin ? "YOU WIN!" : `${name(winner).toUpperCase()} WINS`;
}

export function resultFor(
  view: FuseLaneView,
  viewer: Viewer,
  humans: number,
  seated: boolean,
): ResultModel | undefined {
  if (view.phase !== "over") return;
  const byId = new Map<string, FuseLanePlayerView>();
  for (const player of view.players)
    if (!byId.has(player.id)) byId.set(player.id, player);
  const host = viewer.host && !viewer.display;
  const won = view.winners.filter(
    (id) => (byId.get(id)?.state.finished ?? 0) > 0,
  );
  return {
    title: resultTitle({ view, viewer, humans, seated, won, byId }),
    weeks: view.week,
    rows: view.ranking.flatMap((id, index): ResultRow[] => {
      const player = byId.get(id);
      return player
        ? [
            {
              id,
              slot: player.slot,
              name: player.name,
              you: seated && id === viewer.me,
              bot: player.bot,
              place: view.winners.includes(id) ? 1 : index + 1,
              goals: Math.round(player.progress * 100),
              finished: player.state.finished,
              netWorth: Math.round(player.netWorth),
              degrees: degrees(player.state),
              shifts: player.state.shifts,
            },
          ]
        : [];
    }),
    winnerSlot:
      view.winners.length === 1 ? (byId.get(view.winners[0]!)?.slot ?? -1) : -1,
    local: viewer.local === true,
    host,
    waiting: host ? "" : "Waiting for the host to start a rematch",
  };
}
