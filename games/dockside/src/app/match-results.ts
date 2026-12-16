import type { RoomFrame } from "./play-history.js";
import { COLORS } from "./arena.js";
import { type ResultsReport, type ResultsBar } from "fuse-ui";
import type { GameRoom } from "./dockside-room.js";
import { social } from "./page-services.js";

export function createMatchResults(game: GameRoom) {
  function showResults(
    frame: RoomFrame,
    w: RoomFrame["world"],
    pendingResult: boolean,
  ) {
    const result =
      frame.stage === "over" && w
        ? {
            winners: frame.winners,
            w,
            host: game.access.viewer.host && !game.access.display,
            waiting: game.access.viewer.host ? "" : "Waiting for the host",
            rows: frame.roster,
          }
        : undefined;
    game.layout.liveResults.render(result, {
      friends: social.friends,
      report: (
        { winners, rows: entrants, w: world },
        friend,
      ): ResultsReport => ({
        game: "DOCKSIDE",
        context: "Canal Lock",
        headline:
          winners.length === 2
            ? "Both convoys scored"
            : `${entrants.find((p) => p.id === winners[0])?.name ?? "Pilot"} wins`,
        standings: {
          columns: ["LAUNCHED", "INTERCEPTED", "CAPTURES"],
          rows: entrants
            .map((p) => ({
              id: p.id,
              name: p.name,
              placement: winners.includes(p.id) ? 1 : 2,
              color: COLORS[p.slot]!,
              you: p.id === game.access.viewer.me,
              tag: p.bot ? "AI" : undefined,
              friend:
                p.bot || p.id === game.access.viewer.me
                  ? undefined
                  : friend?.(p.id),
              values: [
                world.rigs[p.slot]!.launched,
                world.rigs[p.slot]!.intercepted,
                world.rigs[p.slot]!.captures,
              ].map(String),
            }))
            .sort((a, b) => a.placement - b.placement),
        },
        highlights: { cards: [] },
      }),
      bar: () => resultActions(game, pendingResult),
    });
  }
  return { showResults };
}

function resultActions(game: GameRoom, pendingResult: boolean): ResultsBar {
  return {
    actions:
      game.access.viewer.host && !game.access.display && !pendingResult
        ? [
            { id: "lobby", label: "Back to lobby" },
            { id: "rematch", label: "REMATCH", primary: true },
          ]
        : [],
    status: pendingResult
      ? "Confirming delivery…"
      : game.access.viewer.host
        ? ""
        : "Waiting for the host",
  };
}
