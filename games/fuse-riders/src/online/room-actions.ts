import { MAX_PLAYERS } from "../engine/tuning.js";
import type { WorldView } from "../engine/view.js";
import { fuseGame } from "./fuse-game.js";
import type {
  RoomPresenterInput,
  RoomView,
  RoomStatus,
  SwitchView,
} from "./room-presenter.js";
/** A room holds at most this many riders, AI included. */
export const MAX_RIDERS = MAX_PLAYERS;

type RoomPhase = WorldView["phase"];
export const BETWEEN_ROUNDS: readonly RoomPhase[] = [
  "lobby",
  "roundOver",
  "matchOver",
];
/**
 * This device's change-sides button, beside READY. The refusal lines are the runtime's own, so a disabled button and
 * a refused tap say the same thing; the button is simply the one that says it first.
 */
function switchView(input: {
  /** This device is in the room at all: a rider or a watcher. Anything else has no side to change.  */
  inRoom: boolean;
  /** Towards a seat (a watcher's SWAP TO PLAYER) rather than towards the watching list (a rider's SWAP TO SPECTATOR). */
  toSeat: boolean;
  solo: boolean;
  displayOnly: boolean;
  phase: RoomPhase;
  /** This device runs the room, did not open it, and has no creator's page to hand the pair to (`switchWriter`). */
  standIn: boolean;
  /** The side being moved to has no room left. */
  full: boolean;
}): SwitchView {
  const text = fuseGame.text;
  const reason = !BETWEEN_ROUNDS.includes(input.phase)
    ? input.toSeat
      ? text.takeSeatInRound
      : text.watchInRound
    : input.standIn
      ? text.switchAsStandIn
      : input.full
        ? input.toSeat
          ? text.full
          : text.watchersFull
        : undefined;
  return {
    // Solo is one device and five AI, and a display is not a member: neither has a side to change. Nor has a device
    // the room does not list yet — it is still being seated, and the join card is what offers it the other side.
    hidden: !input.inRoom || input.solo || input.displayOnly,
    disabled: reason !== undefined,
    label: input.toSeat ? "SWAP TO PLAYER" : "SWAP TO SPECTATOR",
    title:
      reason ??
      (input.toSeat
        ? "Take a seat and ride the next round"
        : "Give your seat up and watch instead"),
  };
}

function readyAction(
  input: RoomPresenterInput,
  { joined, ready }: RoomStatus,
  rematchBlocked: string | undefined,
): RoomView["actions"]["ready"] {
  const { state, playerId, solo, displayOnly } = input;
  return {
    // A vote nothing can act on is not offered. Once the match is over and the room is a rider short, READY FOR
    // REMATCH cannot start anything however many times it is pressed — `start.disabled` has said so all along, but
    // only the manager ever saw that button, so the last rider left pressed a dead one and the room looked hung.
    hidden:
      solo ||
      !joined ||
      displayOnly ||
      rematchBlocked !== undefined ||
      !(state.phase === "lobby" || ready),
    pressed: input.readyPlayers?.includes(playerId) ?? false,
    label: input.readyPlayers?.includes(playerId)
      ? "NOT READY"
      : state.phase === "matchOver"
        ? "READY FOR REMATCH"
        : "READY",
  };
}

function sideAction(
  input: RoomPresenterInput,
  { manages, joined, watching }: RoomStatus,
) {
  const { state, solo, displayOnly } = input;
  // What each side has room for, read the way the runtime reads it: a seat can be reclaimed from a rider the room
  // lists absent (`claimSlot`), and the watching list counts everyone on it, here or not (`spectate`).
  const seatsFull =
    state.players.length >= MAX_RIDERS &&
    state.players.every((p) => p.connected);
  const watchingFull = input.spectators.length >= fuseGame.seating.maxWatchers;
  // A shared screen's first rider manages the room for as long as it lasts, and switches sides perfectly well: the
  // creator's own page writes the pair for it. Only a room whose creator's page has gone has nobody who can.
  const standIn = manages && !input.creator && !input.hostPresent;
  const side = { solo, displayOnly, phase: state.phase, standIn };
  return switchView({
    ...side,
    inRoom: joined || watching,
    toSeat: watching,
    full: watching ? seatsFull : watchingFull,
  });
}
export function actions(
  input: RoomPresenterInput,
  status: RoomStatus,
): RoomView["actions"] {
  const { state, solo } = input;
  const { connected, manages, joined, watching, ready } = status;
  /**
   * Why the room cannot race again from the results screen, when it cannot: a match needs two riders and this one is
   * down to fewer. It happens the moment a rider leaves a two-player room mid-match — the commonest way a room ends up
   * here — and the way out is the lobby, where the invite and ADD AI are. So the screen says this instead of offering
   * a vote that can never carry, and BACK TO LOBBY (below, and in the results dialog) is what is left to press.
   *
   * Bots count: one human and one AI can rematch all evening. Only the lobby's own "waiting" line shares the wording,
   * deliberately — it is the same sentence about the same shortage, and a player meets it in both places.
   */
  const rematchBlocked =
    state.phase === "matchOver" && connected < 2
      ? "Waiting for at least 2 riders"
      : undefined;
  return {
    // A watcher holds no seat and runs nothing, but the action bar is where its way back to a seat lives now, so
    // being in the room at all is enough to show the bar. Everything else in it stays behind its own rule, so a
    // watcher that manages nothing sees exactly one button.
    hidden:
      (!manages && ((!joined && !watching) || solo)) || input.replacedHost,
    /**
     * Which side of the room this device is on. A rider swaps to the watching list, a watcher swaps back to a
     * seat, and the room keeps both of them: neither leaves. Riding is the common case, so a device that is
     * neither yet (still being seated, or refused) gets no button here — the join card is what offers it a side.
     */
    switchSide: sideAction(input, status),
    rematchBlocked,
    ready: readyAction(input, status, rematchBlocked),
    start: {
      label: state.phase === "matchOver" ? "REMATCH" : "START RACE",
      // A rematch during the final pause would skip the match result, the recap and the match report that opens with it.
      disabled:
        connected < 2 ||
        !(state.phase === "lobby" || state.phase === "matchOver") ||
        (state.phase === "matchOver" && !ready),
    },
    // BACK TO LOBBY means nothing in the lobby: no room there shows a dead button, on a phone or a desktop.
    reset: {
      disabled: state.phase === "lobby",
      hidden: input.phoneLobby || state.phase === "lobby",
    },
    // A phone is never the TV; a solo run has no online room to show on one.
    shareHidden: solo || input.phoneLobby,
    addAIDisabled: state.players.length >= MAX_RIDERS,
  };
}
