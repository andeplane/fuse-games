import type { WorldView } from "../engine/view.js";

/**
 * Hides rollback corrections. When the runtime replaces displayed history (its frame revision changes), another
 * rider may jump to where the confirmed inputs put it; instead of snapping, the screen keeps it where it was drawn
 * and lets the offset decay (a 45 ms time constant, nearly gone by 150 ms). The local rider is never smoothed: it
 * must follow its player's hands exactly. A jump larger than `TELEPORT` (a new round) is shown as it is.
 */
export const DECAY_MS = 45,
  TELEPORT = 140;

interface Offset {
  x: number;
  y: number;
}

export interface Smoother {
  /**
   * The view to draw at wall time `nowMs`: `view` with the current offsets applied. `revision` is the runtime's frame
   * revision; `local` is this device's rider slot, or −1.
   */
  apply(
    view: WorldView,
    revision: number,
    nowMs: number,
    local: number,
  ): WorldView;
}

function decay(offsets: Offset[], dt: number) {
  const fade = Math.exp(-dt / DECAY_MS);
  for (const offset of offsets) {
    offset.x *= fade;
    offset.y *= fade;
    if (Math.abs(offset.x) < 0.05) offset.x = 0;
    if (Math.abs(offset.y) < 0.05) offset.y = 0;
  }
}
type Rider = WorldView["riders"][number];
function shifted(rider: Rider, offset: Offset, local: boolean): Rider {
  return local || (!offset.x && !offset.y)
    ? rider
    : {
        ...rider,
        x: rider.x + offset.x,
        // A rider on the deck is never drawn under it.
        y: rider.out || rider.y + offset.y >= 0 ? rider.y + offset.y : 0,
      };
}
export function createSmoother(): Smoother {
  let revision: number | undefined,
    last = -1,
    shown: WorldView | undefined;
  let offsets: Offset[] = [];
  const offsetOf = (slot: number): Offset => (offsets[slot] ??= { x: 0, y: 0 });
  function correct(view: WorldView, previous: WorldView, local: number) {
    for (const [slot, rider] of view.riders.entries()) {
      const was = previous.riders[slot];
      if (slot === local || !was) continue;
      const offset = offsetOf(slot),
        dx = was.x - rider.x,
        dy = was.y - rider.y;
      const far = Math.hypot(dx, dy) > TELEPORT;
      offset.x = far ? 0 : dx;
      offset.y = far ? 0 : dy;
    }
  }
  return {
    apply(view, nextRevision, nowMs, local) {
      const dt = last < 0 ? 0 : Math.max(0, nowMs - last);
      last = nowMs;
      decay(offsets, dt);
      if (revision !== undefined && nextRevision !== revision && shown)
        correct(view, shown, local);
      revision = nextRevision;
      // A new round puts everyone back on the start line: never drag a rider there from where it fell.
      if (shown && shown.round !== view.round) offsets = [];
      const result: WorldView = {
        ...view,
        riders: view.riders.map((rider, slot) =>
          shifted(rider, offsetOf(slot), slot === local),
        ),
      };
      shown = result;
      return result;
    },
  };
}
