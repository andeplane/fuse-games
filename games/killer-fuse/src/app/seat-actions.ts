import { button } from "fuse-ui";
import type { PageModel } from "./presenter.js";
import type { GameRoom } from "./room.js";
import { roomSeatRows } from "./room-model.js";
export function showSeatActions(game: GameRoom, next: PageModel) {
  // Lobby: one row per person, in the numbered slot they hold.
  game.lobby.seatRows = roomSeatRows(next);
  game.lobby.roster.update(
    game.lobby.seatRows.map(({ id, slot, name, status, color }) => ({
      id,
      slot,
      name,
      status,
      color,
    })),
  );
  for (const [id, action] of game.lobby.seatActions)
    if (!game.lobby.seatRows.some((row) => row.id === id)) {
      action.remove();
      game.lobby.seatActions.delete(id);
    }
  for (const row of game.lobby.seatRows) {
    const entry = game.lobby.roster.row(row.id);
    if (!entry) continue;
    const action = seatAction(game, row.id);
    if (action.parentElement !== entry) entry.append(action);
    action.textContent = row.label;
    action.hidden = row.action === "none";
  }
  game.lobby.watchers.textContent = next.lobby.watchers.length
    ? `Watching: ${next.lobby.watchers.join(", ")}`
    : "";
  game.lobby.watchers.hidden = next.lobby.watchers.length === 0;
  game.lobby.takeSeat.hidden = !(next.watching && next.canJoin);
}

function seatAction(game: GameRoom, id: string) {
  let action = game.lobby.seatActions.get(id);
  if (!action) {
    action = button("", "kf-seat-action");
    action.onclick = () => {
      const seat = game.lobby.seatRows.find((other) => other.id === id);
      if (!seat) return;
      // Asking for the seat this device holds takes a wish back.
      const mine = game.match.model?.arena.localSlot ?? -1,
        wanted = seat.action === "withdraw" && mine >= 0 ? mine : seat.slot;
      game.admission.chooseSolo(wanted);
      game.network.runtime.seat(wanted);
    };
    game.lobby.seatActions.set(id, action);
  }
  return action;
}
