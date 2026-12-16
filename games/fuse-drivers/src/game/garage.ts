import { PURCHASE, type PurchaseEntry } from "./entries.js";
import { type ManagementOrigin, type SeatRecord } from "fuse-netcode";
import { buyOffroadUpgrade, createOffroadDriver } from "./offroad/campaign.js";
import { players, seriesComplete, type FuseDriversRoom } from "./room.js";
import { seatEntries, type Streams } from "./room-input.js";

/** The host can buy on the closing tick only from its current stream and before START or NEXT. */
function afterClose(seat: SeatRecord, seq: number, closing?: ManagementOrigin) {
  return (
    closing?.author === seat.id &&
    (seat.generation !== closing.generation || seq >= closing.seq)
  );
}

function buy(
  room: FuseDriversRoom,
  seat: SeatRecord,
  entry: PurchaseEntry,
  closing?: ManagementOrigin,
): void {
  const [seq, , , match, round, finish, item, cash, credits, quantity] = entry;
  const driver = room.garage[seat.id]!;
  if (
    afterClose(seat, seq, closing) ||
    match !== room.matchId ||
    round !== room.round ||
    finish !== room.finishTick ||
    driver.cash !== cash ||
    driver.credits !== credits ||
    driver[item] !== quantity
  )
    return;
  const next = buyOffroadUpgrade(driver, item);
  if (next) room.garage = { ...room.garage, [seat.id]: next };
}

export function shop(
  room: FuseDriversRoom,
  streams: Streams,
  tick: number,
  closing?: ManagementOrigin,
): void {
  if (seriesComplete(room)) return;
  for (const seat of players(room)) {
    if (!seat.connected || seat.bot || !room.garage[seat.id]) continue;
    const purchases = seatEntries(seat, streams, tick)
      .filter((entry): entry is PurchaseEntry => entry[2] === PURCHASE)
      .sort((a, b) => a[0] - b[0]);
    for (const entry of purchases) buy(room, seat, entry, closing);
  }
}

/** Reconnects keep their own wallet. A new lobby or a new seat owner starts with the DOS allowance. */
export function syncLobbyGarage(room: FuseDriversRoom): void {
  const drivers = players(room).filter((seat) => !seat.bot);
  if (
    drivers.length === Object.keys(room.garage).length &&
    drivers.every((seat) => room.garage[seat.id])
  )
    return;
  room.garage = Object.fromEntries(
    drivers.map((seat) => [
      seat.id,
      room.garage[seat.id] ?? createOffroadDriver(),
    ]),
  );
}
