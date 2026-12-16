import {
  LAPSE_MARGIN_MS,
  RoomError,
  type RoomRecord,
  type RoomStore,
} from "./room-store.js";

/** After a prune that could not write, or that left the view as it was: do not ask again at once. */
const PRUNE_RETRY_MS = 5_000;
export interface ExpiringRoom {
  readonly room: RoomRecord;
  cancelExpiry?: () => void;
}
interface Expiry {
  code: string;
  view: ExpiringRoom;
  store: RoomStore;
  deps: {
    now(): number;
    schedule?: (callback: () => void, delayMs: number) => () => void;
    error(kind: string, error: unknown): void;
  };
  same(): boolean;
  close(status: number): void;
  observe(room: RoomRecord): void;
  reschedule(delayMs?: number): void;
}
function lapsed(view: ExpiringRoom, now: number) {
  return Object.values(view.room.members).some(
    (member) => member.expiresAt + LAPSE_MARGIN_MS <= now,
  );
}

function reconcile(
  expiry: Expiry,
  incarnation: string,
  beforeDeadline: boolean,
  current: RoomRecord,
) {
  const { same, close, reschedule, observe, view, deps } = expiry;
  if (!same()) return;
  if (current.incarnation !== incarnation) {
    close(4004);
    return;
  }
  observe(current);
  // A still-lapsed seat after pruning may mean another instance's clock is behind.
  if (same()) {
    if (beforeDeadline)
      reschedule(lapsed(view, deps.now()) ? PRUNE_RETRY_MS : 0);
    else reschedule();
  }
}

function failed(expiry: Expiry, beforeDeadline: boolean, error: unknown) {
  const { same, close, deps, reschedule } = expiry;
  if (error instanceof RoomError && error.status === 404) {
    close(4004);
    return;
  }
  if (!beforeDeadline) {
    close(1012);
    return;
  }
  deps.error("prune", error);
  if (same()) reschedule(PRUNE_RETRY_MS);
}
function expire(expiry: Expiry, incarnation: string) {
  const { same, view, deps, reschedule, store, code } = expiry;
  if (!same()) return;
  const beforeDeadline = view.room.expiresAt > deps.now();
  if (beforeDeadline && !lapsed(view, deps.now())) {
    reschedule();
    return;
  }
  // At the deadline a metadata read protects a renewed room against a delayed watch.
  const read = beforeDeadline ? store.prune(code) : store.get(code);
  void read
    .then((current) => reconcile(expiry, incarnation, beforeDeadline, current))
    .catch((error) => failed(expiry, beforeDeadline, error));
}

/**
 * One timer per watched room, for whichever comes first: the room's deadline, or a seat whose lease ran out. A
 * live member renews with two thirds of its lease left, so a lapsed seat is a page that went away without saying
 * so: one whose socket dropped and that never resumed, or one whose instance died with it. Pruning it is the
 * write that tells the others it left.
 */
export function watchExpiry(
  expiry: Expiry,
  incarnation: string,
  notBefore: number,
): void {
  const { view, deps } = expiry;
  const run = () => expire(expiry, incarnation);
  const due = Math.min(
    view.room.expiresAt,
    ...Object.values(view.room.members).map(
      (member) => member.expiresAt + LAPSE_MARGIN_MS,
    ),
  );
  const delay = Math.max(notBefore, due - deps.now());
  if (deps.schedule) view.cancelExpiry = deps.schedule(run, delay);
  else {
    const timer = setTimeout(run, delay);
    timer.unref();
    view.cancelExpiry = () => clearTimeout(timer);
  }
}
