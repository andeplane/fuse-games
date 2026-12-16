import { matchResult } from "../game/index.js";
import type { IncredibleFuseCallbacks } from "./runtime.js";
import { getPuzzle, PUZZLES } from "../game/machine.js";
import { dueReports, sendReport } from "./reports.js";
import { GAME, TITLE, endpoints, social } from "./workshop-page.js";
import type { Workshop, WorkshopUI } from "./workshop-ui.js";

const colors = ["#5bd7d1", "#ffb365", "#add876", "#ef88aa", "#b59ce3"];
export const roleColor = (slot: number) => colors[slot % colors.length]!;

type RoomFrame = Parameters<IncredibleFuseCallbacks["state"]>[0];

function updateReplayOptions(
  room: Workshop,
  { results }: WorkshopUI,
  canManage: boolean,
) {
  const { solo } = room;
  results.update({
    actions: canManage
      ? [
          { id: "lobby", label: "Choose puzzle" },
          {
            id: "replay",
            label: "Replay",
            primary: !solo || room.settings.puzzleIndex + 1 >= PUZZLES.length,
          },
          ...(solo && room.settings.puzzleIndex + 1 < PUZZLES.length
            ? [{ id: "next", label: "Next puzzle", primary: true }]
            : []),
        ]
      : [],
    status: canManage ? "" : "Waiting for the host",
  });
}

function reportResults(room: Workshop, sent: Set<string>) {
  const { display, session, code } = room;
  const state = room.runtime.roomState();
  if (state && !display && (session.kind === "room" || social.isSignedIn())) {
    for (const report of dueReports(
      state,
      room.me,
      room.runtime.confirmedTick(),
      sent,
    )) {
      sent.add(report.key);
      const route = session.kind === "room" ? "rooms/" + code : "me";
      void sendReport(
        endpoints.apiUrl(
          "/api/games/" + GAME + "/" + route + "/" + report.path,
        ),
        report,
        {
          fetch: social.reportFetch,
          ...(session.kind === "room" ? { roomToken: session.token } : {}),
        },
      );
    }
  }
}

export function workshopResults(room: Workshop, ui: WorkshopUI) {
  const { solo } = room;
  const { inspectResult, completion, results } = ui;
  const sent = new Set<string>();
  let resultKey = "";
  let celebrationTimer: number | undefined;
  function showPuzzleResult(frame: RoomFrame) {
    const state = room.runtime.roomState();
    const result = state && matchResult(state);
    const key = JSON.stringify([frame.matchId, result?.players]);
    if (key !== resultKey) {
      if (!resultKey) {
        celebrationTimer = window.setTimeout(() => {
          inspectResult.hidden = false;
          completion.showModal();
        }, 1400);
      }
      resultKey = key;
      const puzzle = getPuzzle(frame.machine.puzzle);
      results.show({
        game: TITLE,
        kicker: "Puzzle complete",
        headline: puzzle.title,
        summary: puzzle.goal,
        accent: "#70ddd3",
        emblem: "✓",
        standings: solo
          ? undefined
          : {
              title: "Workshop crew",
              nameLabel: "Builder",
              columns: [],
              rows: (result?.players ?? []).map((p) => ({
                id: p.playerId,
                placement: p.matchPlacement,
                name: p.name,
                color: roleColor(p.slot),
                you: p.playerId === room.me,
                values: [],
              })),
            },
      });
    }
  }

  function update(frame: RoomFrame, canManage: boolean) {
    if (frame.phase === "over") {
      showPuzzleResult(frame);
      updateReplayOptions(room, ui, canManage);
    } else if (results.open) {
      window.clearTimeout(celebrationTimer);
      inspectResult.hidden = true;
      completion.close();
      results.hide();
      resultKey = "";
    }
  }
  return {
    update,
    reportResults: () => reportResults(room, sent),
    cancel: () => window.clearTimeout(celebrationTimer),
  };
}
