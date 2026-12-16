import { isAimingGun } from "../engine/gun.js";
import type { WorldView } from "../engine/view.js";
import { powerLabel } from "../render/power-indicator.js";
import {
  matchWinnerName,
  roundWinnerName,
  showsRoundResult,
} from "../client/arena-announcer.js";
import type {
  FireView,
  RoomStatus,
  RoomPresenterInput,
} from "./room-presenter.js";
/** Match score units per point. */
const UNITS = 60;
/** Ticks per second, for the recharge and countdown seconds the buttons show. */
const TICKS_PER_SECOND = 20;
const LIVE: readonly WorldView["phase"][] = ["playing", "countdown"];

const scoreText = (units: number) => `${units / UNITS}`;

type Rider = WorldView["players"][number];
export function scoreLine(player: Rider) {
  return `${scoreText(player.matchScoreUnits)} PTS · +${scoreText(player.roundScoreUnits)}`;
}

function lobbyNotice(
  { solo }: RoomPresenterInput,
  { watching, joined, manages }: RoomStatus,
): string {
  return solo
    ? "Choose your rivals, then start the race"
    : watching
      ? "Watching · waiting for the race to start"
      : joined && !manages
        ? "Waiting for the host to start"
        : "Join your friends, then start the race";
}
export function notice(input: RoomPresenterInput, status: RoomStatus): string {
  const { state, playerId } = input;
  const { player, joined, ready } = status;
  if (state.phase === "lobby") return lobbyNotice(input, status);
  if (state.phase === "countdown")
    return `READY · ${Math.max(0, Math.ceil(((state.phaseEndsAtTick ?? state.tick) - state.tick) / TICKS_PER_SECOND))}`;
  if (showsRoundResult(state))
    return state.roundWinnerId === playerId
      ? "You win this round"
      : `${roundWinnerName(state) ?? "Nobody"} wins this round`;
  if (state.phase === "matchOver") {
    const winner = matchWinnerName(state);
    // The notice is narrow on a phone: the result alone while its beat lasts, then the short form the smokes wait for.
    if (ready) return `${winner ?? "Shared victory"} · MATCH COMPLETE`;
    if (winner === undefined) return "Shared victory";
    return state.matchWinnerId === playerId
      ? "You win the match"
      : `${winner} wins the match`;
  }
  if (player?.waitingForNextRound) return "You’re in — joining next round";
  if (!player?.alive && joined) return "Eliminated — next round soon";
  return "";
}

function fireLabel(state: WorldView, player: Rider, bombHeld: boolean) {
  const remaining = Math.max(0, player.bombReadyAtTick - state.tick);
  if (remaining) return `${Math.ceil(remaining / TICKS_PER_SECOND)}s RECHARGE`;
  if (player.gunArmed)
    return isAimingGun(player) ? "STEER TO AIM · RELEASE!" : "HOLD TO AIM GUN";
  if (player.shellArmed) return "FIRE SHELL";
  return bombHeld ? "RELEASE!" : "HOLD TO FIRE";
}
function fire(
  state: WorldView,
  player: WorldView["players"][number] | undefined,
  bombHeld: boolean,
): FireView {
  const gunReady =
    !!player?.alive && !!player.gunArmed && state.phase === "playing";
  const label = player ? fireLabel(state, player, bombHeld) : undefined;
  return {
    weapon: player?.gunArmed
      ? "gun"
      : player?.shellArmed
        ? "shell"
        : player?.fiveShotArmed
          ? "five"
          : player?.tripleShotArmed
            ? "triple"
            : "bomb",
    gunReady,
    title: gunReady
      ? "Tap to fire Gun, or hold and steer to aim (Space)"
      : "Hold to charge, release to fire (Space)",
    label,
  };
}

export function riderView(
  input: RoomPresenterInput,
  { player, clock }: RoomStatus,
) {
  const { state, displayOnly } = input;
  const fireView = fire(state, player, input.bombHeld);
  return {
    fire: fireView,
    power: {
      hidden: !player || displayOnly || !LIVE.includes(state.phase),
      text: player
        ? powerLabel(
            player.powerPickups,
            player.extraBombs,
            player.grip,
            player.rangeLevel,
          )
        : "",
    },
    playerColor: player?.color,
    // Phone HUD: who you are, what the fire button would do, match points and the clock.
    hudHidden: !player || !input.mobileActive,
    hud: player
      ? {
          fire:
            state.phase === "playing" && player.alive
              ? (fireView.label ?? "")
              : player.alive || state.phase !== "playing"
                ? ""
                : "WIPED OUT",
          wins: scoreLine(player),
          clock,
        }
      : undefined,
  };
}
