import { TICK_MS, createLeadClock, ticksAhead } from "fuse-netcode";
import { mountArena, renderSnapshot } from "./arena/index.js";
import { createSmoother, forward, type Lead } from "./forward.js";
import { type FuseDriversCallbacks } from "./runtime.js";
import type { GameRoom } from "./driving-room.js";
import { stadiumTheme, GAME, drawAhead, probe } from "./page-services.js";

type Runtime = GameRoom["network"]["runtime"];
type Room = ReturnType<Runtime["roomState"]>;
type Timing = ReturnType<Runtime["frameTiming"]>;
type View = Parameters<FuseDriversCallbacks["state"]>[0];
interface CameraFrame {
  room: Room;
  timing: Timing;
  latest: View;
  now: number;
}

export function createRaceCamera(game: GameRoom) {
  const { runtime } = game.network;

  // ---- drawing: the newest folded race played forward to the clock, once per animation frame ----
  const smoother = createSmoother(),
    leadClock = createLeadClock();
  function ensureArena(drawArena: boolean) {
    if (!game.presentation.arena && drawArena)
      game.presentation.arena = mountArena(game.race.canvas, {
        theme: () => stadiumTheme,
        onReady: () => {
          game.race.canvas.dataset.ready = "true";
        },
        assetBase: `${import.meta.env.BASE_URL}${GAME}/assets/`,
        onError: (error: unknown) => {
          // The race keeps running without a picture; say so rather than leaving a black rectangle.
          console.error("arena", error);
          game.messages.say("The arena could not start", "error");
        },
      });
  }

  function syncRaceAudio(room: Room, timing: Timing, drawArena: boolean) {
    if (room && drawArena && !document.hidden) {
      const own = room.grid.indexOf(runtime.self);
      game.presentation.raceAudio.observe(
        `${room.matchId}:${room.round}`,
        room.race,
        own >= 0 ? own : (room.race?.placements[0] ?? 0),
        timing?.revision ?? 0,
      );
    } else {
      game.presentation.raceAudio.stop();
    }
  }

  function drawRace(room: Room, timing: Timing, latest: View) {
    const frame = { room, timing, latest, now: performance.now() };
    const lead = predictRace(runtime, leadClock, frame);
    if (lead && room) paintLead(room, lead, frame);
    else paintFold(game, frame);
  }
  function paintLead(
    room: NonNullable<Room>,
    lead: Lead,
    { timing, now, latest }: CameraFrame,
  ): void {
    const own = room.grid.indexOf(runtime.self);
    smoother.begin(
      `${room.matchId}:${room.round}`,
      timing?.revision ?? 0,
      room.tick,
      room.grid.map((id) => room.controls[id] ?? 0),
      now,
    );
    if (probe)
      publishLead(
        now,
        renderSnapshot(lead.previous, lead.race, lead.alpha)[own]?.heading,
      );
    game.presentation.arena?.render(
      latest,
      lead.alpha,
      game.access.display ? undefined : runtime.self,
      {
        previous: lead.previous,
        current: lead.race,
        place: (slot, pose) =>
          slot === own ? pose : smoother.place(slot, pose),
      },
    );
  }
  return { ensureArena, syncRaceAudio, drawRace };
}
function publishLead(now: number, heading: number | undefined): void {
  Reflect.set(window, "__leadProbe", { at: now, x: heading, y: 0 });
}

/** Only predict from the fold the player can see, using the same clock sample as the camera. */
function predictRace(
  runtime: Runtime,
  leadClock: ReturnType<typeof createLeadClock>,
  { room, timing, latest, now }: CameraFrame,
): Lead | undefined {
  if (
    !drawAhead ||
    !timing ||
    room?.stage !== "running" ||
    !room.race ||
    room.race !== latest.race
  )
    return undefined;
  return forward(
    room,
    leadClock(ticksAhead(timing), timing.newer.logTick, now),
    runtime.self,
    runtime.heldNow,
  );
}
function paintFold(game: GameRoom, { room, latest, now }: CameraFrame): void {
  const { runtime } = game.network;
  // Views arrive one log tick apart; alpha is how far into that gap this frame falls.
  const alpha = Math.min(1, Math.max(0, (now - game.events.viewAt) / TICK_MS));
  if (probe && latest.race) {
    const slot = room?.grid.indexOf(runtime.self) ?? -1;
    publishLead(
      now,
      renderSnapshot(game.events.shownBefore, latest.race, alpha)[slot]
        ?.heading,
    );
  }
  game.presentation.arena?.render(
    latest,
    alpha,
    game.access.display ? undefined : runtime.self,
  );
}
