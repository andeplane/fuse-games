import { CAPACITY, TICKS_PER_SECOND } from "../game/basics.js";
import { type FuseLanePlayerView, type FuseLaneView } from "../game/game.js";
import { type PlayerState } from "../game/state.js";
import {
  type LobbyModel,
  type ScreenModel,
  type Viewer,
} from "./screen-model.js";
import { colorOf, listNames } from "./labels.js";

export function lobby(view: FuseLaneView, viewer: Viewer): LobbyModel {
  const players = view.players,
    host = viewer.host && !viewer.display;
  // Until you pick, you play for the first person's picks (as the rules do), else the defaults.
  const leader = players.find((player) => !player.bot && view.goals[player.id]);
  const mine = view.goals[viewer.me] ??
    (leader ? view.goals[leader.id] : undefined) ?? [50, 50, 50, 50];
  const own = players.find((player) => player.id === viewer.me);
  const seated = own !== undefined;
  return {
    ...(own && !viewer.display
      ? { own: { name: own.name, slot: own.slot } }
      : {}),
    members: players.map((player) => ({
      id: player.id,
      slot: player.slot,
      name:
        player.id === viewer.me && player.name !== "You"
          ? `${player.name} (you)`
          : player.name,
      status: player.bot ? "BOT" : player.present ? "READY" : "AWAY",
      avatar: player.avatarId,
      color: colorOf(player.slot),
    })),
    canStart: host && players.length >= 2,
    showStart: host,
    note:
      players.length >= 2
        ? host
          ? ""
          : "Waiting for the host to start"
        : viewer.display || !host
          ? "Waiting for players"
          : "Add a bot or invite a friend: two players start a match",
    canAddBot: host && players.length < CAPACITY,
    level: view.level,
    canSetLevel: host,
    removable: host
      ? players.filter((player) => player.bot).map((player) => player.id)
      : [],
    goals: [...mine],
    canPickGoals: seated && !viewer.display,
    weekSeconds: view.weekSeconds,
    canSetWeek: host,
    shared: viewer.shared,
    canShare: host,
  };
}

/** Online, everyone plays the week at once: once yours is over, who it still waits for and for how long. */
export function waitingFor(
  view: FuseLaneView,
  viewer: Viewer,
  players: readonly FuseLanePlayerView[],
  me: PlayerState | undefined,
): { waiting: string } | Record<string, never> {
  if (
    viewer.local ||
    view.turns ||
    view.phase !== "running" ||
    view.part !== "week" ||
    !me?.done
  )
    return {};
  // Nobody waits for someone who is not here.
  const left = players.filter(
    (player) => !player.state.done && player.present && player.id !== viewer.me,
  );
  const seconds = Math.ceil(view.timerTicks / TICKS_PER_SECOND);
  const people = left.filter((player) => !player.bot).map((p) => p.name);
  return {
    waiting:
      left.length === 0
        ? "Your week is over. Monday is coming"
        : people.length === 0
          ? "Your week is over. The AI are finishing theirs"
          : `Your week is over. Waiting for ${listNames(people)} · ${seconds}s`,
  };
}

/** The TV's clock: the week, the real seconds left and how many have finished. */
export function tvClock(
  view: FuseLaneView,
  players: readonly FuseLanePlayerView[],
): NonNullable<ScreenModel["tv"]> {
  const done = players.filter(
    (player) => player.state.done || !player.present,
  ).length;
  return {
    headline: `WEEK ${view.week}`,
    seconds: Math.ceil(view.timerTicks / TICKS_PER_SECOND),
    timer: Math.max(0, Math.min(1, view.timerTicks / (view.partTicks || 1))),
    line:
      done === 0
        ? "Everyone is out in Fusetown"
        : `${done} of ${players.length} done for the week`,
  };
}
