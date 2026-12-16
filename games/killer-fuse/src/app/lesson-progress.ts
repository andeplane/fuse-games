import type { Frame } from "fuse-netcode";
import { el } from "fuse-ui";
import { type View, type Settings } from "../online/index.js";
import {
  FRESH,
  LESSONS,
  advance,
  factsOf,
  playSeconds,
  recordTime,
  setupAction,
  stepText,
  tutorialSettings,
} from "./tutorial.js";
import { type PageModel } from "./presenter.js";
import type { GameRoom } from "./room.js";
import { store, withFlags, endpoints } from "./page-services.js";

export function syncLesson(
  game: GameRoom,
  frame: Frame<View>,
  roomSettings: Settings,
  next: PageModel,
) {
  const { lesson } = game.access;
  if (!lesson) return;
  const action = prepareLesson(game, frame, roomSettings, lesson);
  const world = frame.world,
    facts =
      world && next.arena.localSlot === lesson.slot && next.playing
        ? factsOf(world, lesson.slot, {
            kills: frame.stats[game.access.viewer.me]?.kills ?? 0,
            presses: game.match.presses,
            attacks: game.match.attacks,
          })
        : undefined;
  if (facts && action === "none")
    game.match.progress = advance(lesson, game.match.progress, facts);
  let line = stepText(lesson, game.match.progress, game.input.lessonDevice());
  if (game.match.progress.outcome === "won" && world) {
    // The time is the frame the last step finished on; later frames only show it.
    if (game.match.recorded === undefined) {
      const seconds = playSeconds(world.step);
      game.match.recorded = {
        seconds,
        best: recordTime(store, lesson.id, seconds),
      };
    }
    line = `${line} in ${game.match.recorded.seconds} s · best ${game.match.recorded.best} s`;
  }
  game.arena.lessonText.textContent = line;
  showLessonActions(game, lesson);
}

function showLessonActions(game: GameRoom, lesson: (typeof LESSONS)[number]) {
  const done = game.match.progress.outcome === "won",
    following = LESSONS[LESSONS.indexOf(lesson) + 1];
  if (game.arena.lessonActions.dataset.done !== String(done)) {
    game.arena.lessonActions.dataset.done = String(done);
    const links: HTMLElement[] = [];
    if (done && following) {
      const next = el("a", `NEXT: ${following.title}`, "fui-button");
      next.href = withFlags(
        endpoints.appUrl(`?solo=1&tutorial=${following.id}`),
      );
      links.push(next);
    }
    const back = el("a", "LESSONS", "fui-button");
    back.href = withFlags(endpoints.appUrl());
    links.push(back);
    game.arena.lessonActions.replaceChildren(...links);
  }
  game.arena.lessonBar.dataset.outcome = game.match.progress.outcome;
}

function prepareLesson(
  game: GameRoom,
  frame: Frame<View>,
  roomSettings: Settings,
  lesson: (typeof LESSONS)[number],
) {
  const mine = frame.seats.find((seat) => seat.id === game.access.viewer.me),
    action = setupAction(
      {
        stage: frame.stage,
        slot: mine && !mine.watcher ? mine.slot : -1,
        settings: roomSettings,
      },
      lesson,
      game.match.progress.outcome,
    );
  if (frame.matchId !== game.match.lessonMatch) {
    game.match.lessonMatch = frame.matchId;
    game.match.progress = FRESH;
    game.match.recorded = undefined;
  }
  const key = `${action}:${frame.stage}:${frame.matchId}`,
    now = performance.now();
  if (
    action !== "none" &&
    (game.match.asked.key !== key || now - game.match.asked.at > 1500)
  ) {
    game.match.asked = { key, at: now };
    if (action === "seat") game.network.runtime.seat(lesson.slot);
    else if (action === "settings")
      game.network.runtime.command({
        type: "settings",
        settings: tutorialSettings(roomSettings, lesson),
      });
    else game.network.runtime.command({ type: "action", action });
  }
  return action;
}
