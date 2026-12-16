import { sortedPlayers } from "./game.js";
import { PRESENCE, type Entry } from "./input-log.js";
import type { RoomState } from "./apply-tick.js";

/**
 * Who manages the room when those before them are absent: the creator, then the connected human riders in seat order,
 * then the connected spectators by id. Seat order is what a player reads off the lobby list, so the room passes to the
 * rider in the next seat down rather than to whoever holds the lowest member id. Watchers rank last because a room with
 * a seat left in it should be managed from that seat, but they do rank: a room whose riders all dropped is still run by
 * whoever is left watching.
 */
export function successionOrder(
  state: RoomState,
  creatorId: string,
  /** Rank away members too, as if present: the order in which absence may be recorded (`permitted`). */
  withAway = false,
): string[] {
  const ranked = (present: boolean, away: boolean) =>
    present || (withAway && away);
  return [
    creatorId,
    ...sortedPlayers(state.game)
      .filter(
        (player) =>
          !state.bots.has(player.id) &&
          player.id !== creatorId &&
          ranked(
            player.connected && state.folds.get(player.id)?.away !== true,
            state.folds.get(player.id)?.away === true,
          ),
      )
      .map((player) => player.id),
    ...[...state.spectators]
      .filter(
        ([id, spectator]) =>
          id !== creatorId &&
          ranked(
            spectator.connected && spectator.away !== true,
            spectator.away === true,
          ),
      )
      .map(([id]) => id)
      .sort(),
  ];
}
/** Whether the room lists this member as present, in a seat or in the watching list, and not away (`Fold.away`). */
export function memberConnected(state: RoomState, id: string): boolean {
  return (
    (state.game.players.get(id)?.connected === true &&
      state.folds.get(id)?.away !== true) ||
    (state.spectators.get(id)?.connected === true &&
      state.spectators.get(id)?.away !== true)
  );
}
/** Whether this member holds a seat (not a bot's) or a place in the watching list, present or not. */
export function memberListed(state: RoomState, id: string): boolean {
  return (
    (state.game.players.has(id) && !state.bots.has(id)) ||
    state.spectators.has(id)
  );
}
/** Whether this member logged itself away and has not logged its return. */
export function memberAway(state: RoomState, id: string): boolean {
  return (
    state.folds.get(id)?.away === true ||
    state.spectators.get(id)?.away === true
  );
}
/** The lowest connected human other than the creator: it manages the room while the creator is absent. */
export function delegate(
  state: RoomState,
  creatorId: string,
): string | undefined {
  return successionOrder(state, creatorId)[1];
}
/**
 * Which non-creator stream may carry management entries right now: the delegate, only while the creator is disconnected.
 * A creator watching from the spectator row counts as present and keeps the crown, so a room only ever has one manager
 * once its creator has said what it is; a creator with no record at all (a TV host that never took a seat) still makes
 * the next member a manager beside it.
 */
export function actingCreator(
  state: RoomState,
  creatorId: string,
): string | undefined {
  return memberConnected(state, creatorId)
    ? undefined
    : delegate(state, creatorId);
}
function canReportAbsent(
  order: string[],
  manager: string,
  targetId: string,
): boolean {
  const rank = order.indexOf(manager);
  const target = order.indexOf(targetId);
  return rank > 0 && target >= 0 && target < rank;
}
/**
 * Whether a management entry from `manager` applies: the creator always; the delegate while the creator is absent; and any
 * connected human may record the absence of someone ahead of it in the succession order, so a creator and a delegate that
 * drop together are both marked absent by the next rider rather than leaving the room stalled. Any member may log its own
 * presence: `PRESENCE false` about itself while present steps it away (`Fold.away`), and `PRESENCE true` about itself
 * while away brings it back. Nothing else from an away member applies.
 */
export function permitted(
  state: RoomState,
  creatorId: string,
  manager: string,
  entry: Entry,
): boolean {
  if (entry[2] === PRESENCE && entry[3] === manager) {
    // Stepping away needs a place in the room, not presence: a member the manager logged absent a moment before its
    // own away entry folds is still stepping away, or its throttled packets would have the manager flap it again.
    if (entry[4] === false)
      return memberListed(state, manager) && !memberAway(state, manager);
    if (memberAway(state, manager)) return true;
  }
  // An away member steps back in before anything else it logs applies, the creator included — except the one entry §9
  // gives every ranked member: the absence of someone ahead of it. Without it, a member whose last peer died unlogged
  // while it was away could neither record that death nor return, and the room stood still (#361 review).
  if (memberAway(state, manager)) {
    if (entry[2] !== PRESENCE || entry[4] !== false) return false;
    return canReportAbsent(
      successionOrder(state, creatorId, true),
      manager,
      entry[3],
    );
  }
  if (manager === creatorId) return true;
  const order = successionOrder(state, creatorId);
  if (!order.includes(manager)) return false;
  if (
    entry[2] === PRESENCE &&
    entry[4] === false &&
    canReportAbsent(order, manager, entry[3])
  )
    return true;
  return actingCreator(state, creatorId) === manager;
}

/**
 * Who runs the room for the players: the one name the screens show as HOST, and the one the room commands are gated on.
 * It is the log's own answer — the creator while present or voluntarily away, otherwise whoever the duties fall to — so
 * every replica names the same member from the same fold.
 *
 * It does not try to be cleverer than the log about a creator the room has no record of, which is a host driving a
 * shared screen from a page that took no seat. There the crown goes to the rider in the first seat, beside the
 * creator's own page, which keeps its controls because it knows it is the creator (`RoomRuntime.managing`). That is
 * what the log has always permitted there (`permitted` accepts every management kind from that rider, ADR 047 §9), and
 * the alternative is worse: any rule that keeps the crown on an unrecorded creator also keeps it on one that has left,
 * and a room whose crown sits on a member no device answers for cannot be started, rematched or emptied by anyone.
 * A creator that means to hand the room over for good is ADR 047 N5.
 */
export function roomManager(state: RoomState, creatorId: string): string {
  // Stepping away is not leaving: a creator whose page is merely hidden keeps the crown, while the log duties still
  // pass to the delegate below (ADR 047 §12, and `roomManager` in `packages/fuse-netcode/src/management.ts`, which is
  // the copy the screens actually read — this one answers the same so the two can be compared).
  if (memberAway(state, creatorId)) return creatorId;
  return actingCreator(state, creatorId) ?? creatorId;
}
