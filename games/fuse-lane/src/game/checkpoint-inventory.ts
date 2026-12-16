import { MAX_WEEKS } from "./basics.js";
import { ASSET_COUNT } from "./data/economy.js";
import { DURABLES, type DurableId } from "./data/items.js";
import { COURSES, JOBS, LESSONS } from "./data/jobs.js";
import { type ShelfItem } from "./rules.js";
import { type Owned, type Pawned } from "./state.js";
import { MAX_TICKETS, SHELF_MAX } from "./resale.js";
import {
  plain,
  int,
  bool,
  text,
  keys,
  list,
  type Fields,
  MONEY,
  goals,
} from "./checkpoint-fields.js";

function decodePawned(raw: unknown): Pawned[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_TICKETS) return;
  const out: Pawned[] = [];
  for (const ticket of raw) {
    if (
      !plain(ticket) ||
      !keys(ticket, ["item", "paid", "cheap", "due"]) ||
      !int(ticket.item, 0, DURABLES.length - 1) ||
      !int(ticket.paid, 0, MONEY) ||
      !bool(ticket.cheap) ||
      !int(ticket.due, 0, MAX_WEEKS + 20)
    )
      return;
    out.push({
      item: ticket.item,
      paid: ticket.paid,
      cheap: ticket.cheap,
      due: ticket.due,
    });
  }
  return out;
}
export function decodeShelf(raw: unknown): ShelfItem[] | undefined {
  if (!Array.isArray(raw) || raw.length > SHELF_MAX) return;
  const out: ShelfItem[] = [];
  for (const offer of raw) {
    if (
      !plain(offer) ||
      !keys(offer, ["item", "price"]) ||
      !int(offer.item, 0, DURABLES.length - 1) ||
      !int(offer.price, 0, MONEY)
    )
      return;
    out.push({ item: offer.item, price: offer.price });
  }
  return out;
}

function decodeDurables(
  raw: unknown,
): Partial<Record<DurableId, Owned>> | undefined {
  if (!plain(raw)) return;
  const out: Partial<Record<DurableId, Owned>> = {};
  for (const [id, owned] of Object.entries(raw)) {
    if (
      !(DURABLES as readonly string[]).includes(id) ||
      !plain(owned) ||
      !keys(owned, ["n", "paid", "cheap"])
    )
      return;
    if (!int(owned.n, 0, 1) || !int(owned.paid, 0, MONEY) || !bool(owned.cheap))
      return;
    out[id as DurableId] = { n: owned.n, paid: owned.paid, cheap: owned.cheap };
  }
  return out;
}

export function decodeBelongings(r: Fields) {
  const holdings = list(
      r.holdings,
      ASSET_COUNT,
      (value): value is number => int(value, 0, MONEY),
      true,
    ),
    clothes = list(
      r.clothes,
      3,
      (value): value is number => int(value, 0, 10_000),
      true,
    ),
    failed = list(r.failed, JOBS.length, (value): value is number =>
      int(value, 0, JOBS.length - 1),
    ),
    courses = list(
      r.courses,
      COURSES.length,
      (value): value is number => int(value, -1, LESSONS),
      true,
    ),
    notices = list(r.notices, 12, text),
    durables = decodeDurables(r.durables),
    pawned = decodePawned(r.pawned),
    picked = goals(r.goals);
  if (
    !holdings ||
    !clothes ||
    !failed ||
    !courses ||
    !notices ||
    !durables ||
    !pawned ||
    !picked
  )
    return;
  return {
    holdings,
    clothes,
    failed,
    courses,
    notices,
    durables,
    pawned,
    picked,
  };
}
