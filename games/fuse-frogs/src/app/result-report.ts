import {
  playerResultRows,
  createTopResultHighlight,
  roomResultsBar,
  type ResultsBar,
  type ResultsHighlight,
  type ResultsReport,
} from "fuse-ui";
import type { ResultModel } from "./presenter.js";

/** What the page lends the report: a seat's colour and the friend buttons. */
export interface ReportParts {
  color(slot: number): string;
  /** FRIENDS or + ADD FRIEND for another player whose account is known. */
  friend?(id: string): HTMLElement | undefined;
}

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** A solo run: the swarms against this browser's best. */
function soloReport(result: ResultModel, parts: ReportParts): ResultsReport {
  const me = result.rows[0];
  const color = parts.color(me?.slot ?? 0);
  const winners = me ? [{ name: me.name, color }] : [];
  // The best as it stands after this run.
  const best = result.newBest
    ? result.swarms
    : Math.max(result.best ?? 0, result.swarms);
  const cards: ResultsHighlight[] = [];
  if (result.newBest)
    cards.push({
      icon: "▲",
      title: "New best",
      winners,
      detail:
        result.best === undefined
          ? "Your first run on this device."
          : `${count(result.swarms - result.best, "swarm")} more than your best before.`,
    });
  return {
    game: "FUSE FROGS",
    kicker: "RUN OVER",
    headline: result.title,
    summary: result.newBest
      ? "NEW BEST!"
      : best > 0
        ? `Best ${count(best, "swarm")}`
        : "Clear a swarm to set a best",
    accent: color,
    standings: {
      title: "YOUR RUN",
      columns: ["SWARMS", "BEST", "TAPS"],
      rows: me
        ? [
            {
              id: me.id,
              placement: 1,
              name: me.name,
              color,
              you: true,
              values: [String(me.swarms), String(best), String(me.taps)],
            },
          ]
        : [],
    },
    highlights: {
      title: "RUN HIGHLIGHTS",
      cards,
      empty:
        "Every swarm cleared adds time: tap fast, aim for the odd ones out.",
    },
  };
}

/** A room's run: everyone ranked by swarms cleared. */
export function resultReport(
  result: ResultModel,
  parts: ReportParts,
): ResultsReport {
  if (result.solo) return soloReport(result, parts);
  const rows = playerResultRows(result.rows, parts, {
    colorKey: (row) => row.slot,
    values: (row) => [String(row.swarms), String(row.taps)],
  });
  const cards: ResultsHighlight[] = [];
  const most = createTopResultHighlight(
    result.rows,
    (row) => parts.color(row.slot),
    cards,
  );
  most(
    (row) => row.swarms,
    (best) => ({
      icon: "◆",
      title: "Biggest run",
      detail: `${count(best, "swarm")} before the clock ran out.`,
    }),
  );
  most(
    (row) => row.taps,
    (best) => ({
      icon: "✦",
      title: "Fastest fingers",
      detail: `${count(best, "tap")} in one run.`,
    }),
  );
  const winner = result.rows.find((row) => row.slot === result.winnerSlot);
  return {
    game: "FUSE FROGS",
    context: count(result.rows.length, "player"),
    headline: result.title,
    ...(winner
      ? {
          summary: `${count(winner.swarms, "swarm")} cleared`,
          accent: parts.color(winner.slot),
        }
      : {}),
    standings: {
      columns: ["SWARMS", "TAPS"],
      rows,
      note: "Ties go to whoever cleared their last swarm first.",
    },
    highlights: { cards },
  };
}

/** The bar under the report: PLAY AGAIN leads, the host can go back to the lobby; everyone else waits. */
export function resultBar(result: ResultModel): ResultsBar {
  if (result.solo)
    return {
      actions: [{ id: "rematch", label: "PLAY AGAIN", primary: true }],
    };
  const bar = roomResultsBar(result);
  return {
    ...bar,
    actions: bar.actions.map((action) =>
      action.id === "rematch" ? { ...action, label: "PLAY AGAIN" } : action,
    ),
  };
}
