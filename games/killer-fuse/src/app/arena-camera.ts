import { createLeadClock, ticksAhead } from "fuse-netcode";
import { createArenaView } from "../render/index.js";
import { ArenaDriver } from "./arena.js";
import { createForward, createSmoother } from "./forward.js";
import type { GameRoom } from "./room.js";
import { ART_URL } from "./page-services.js";
import { drawAhead, probe } from "./preferences.js";

export function createArenaCamera(game: GameRoom) {
  // Drawing: the newest folded round played forward to the clock, once per animation frame (`forward.ts`).
  const forward = createForward(),
    smoother = createSmoother(),
    leadClock = createLeadClock();
  const driver = new ArenaDriver({
    create: createArenaView,
    host: game.arena.canvasHost,
    artUrl: ART_URL,
    timing: () => game.network.runtime.frameTiming(),
    picture: (timing) => {
      const source = drawAhead ? game.network.runtime.ahead() : undefined;
      // Only while the newest frame is the room's newest round: mid-replay and outside play the frames are blended.
      if (!source || source.tick !== timing.newer.logTick) return undefined;
      const now = performance.now(),
        revision = timing.revision ?? 0;
      return smoother.apply(
        forward(
          source,
          `${revision}:${source.game}:${source.tick}`,
          leadClock(ticksAhead(timing), timing.newer.logTick, now),
        ),
        { revision, ...source },
        now,
        game.match.model?.arena.localSlot ?? -1,
      );
    },
    ...(probe
      ? {
          drawn: (current, alpha, previous) => {
            const slot = game.match.model?.arena.localSlot ?? -1,
              to = current.units[slot],
              from = previous.units[slot] ?? to;
            window.__killerFuseProbe = {
              at: performance.now(),
              step: current.step,
              x: to && from ? from.x + (to.x - from.x) * alpha : undefined,
              y: to && from ? from.y + (to.y - from.y) * alpha : undefined,
            };
          },
        }
      : {}),
    confirmed: () => game.network.runtime.confirmedTick(),
    // A kill, a gate opening or a sting holds the music down for a moment so it is heard over it.
    duck: () => game.sound.music.duck(),
  });
  return { driver };
}
