import { createLeadClock, ticksAhead, type FrameTiming } from "fuse-netcode";
import type Phaser from "phaser";
import type { RoundView } from "../engine/index.js";
import type { View } from "../online/game.js";
import type { BombersRuntime } from "../online/runtime.js";
import { RoundScene, type PlayerLook } from "../render/round-scene.js";
import type { GameAudio } from "./audio/index.js";
import { createForward, createSmoother } from "./forward.js";
import { OnlineSource } from "./online-source.js";
import type { Model, Viewer } from "./presenter.js";
import { flags } from "./room-environment.js";

interface RoomScene {
  game: Phaser.Game;
  audio: GameAudio;
  viewer: Viewer;
  runtime(): BombersRuntime;
  dead(): boolean;
}

function publishProbe(source: OnlineSource) {
  if (flags.has("probe")) {
    // Where this device's gunship (its ghost once it falls) would be drawn right now.
    const sampled = source;
    Object.assign(window, {
      fuseBombersProbe: () => {
        const view = sampled.peek(),
          ship = view.castles[sampled.follow ?? -1],
          body = ship?.alive
            ? ship
            : view.ghosts.find((ghost) => ghost.owner === sampled.follow);
        return { tick: view.tick, x: body?.x, y: body?.y };
      },
    });
  }
}

function createPicture(runtime: RoomScene["runtime"], viewer: Viewer) {
  // Drawing: the newest folded round played forward to the clock, once per animation frame (`forward.ts`).
  // `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against; `?probe`
  // publishes `window.fuseBombersProbe()`, where this device's gunship would be drawn now, for latency measurements.
  const forward = createForward(),
    smoother = createSmoother(),
    leadClock = createLeadClock(),
    drawAhead = flags.get("lead") !== "off";
  const picture = (timing: FrameTiming<View>): RoundView | undefined => {
    const base = timing.newer.world,
      ahead = drawAhead && base ? runtime().ahead() : undefined;
    // Only while the newest frame is the room's newest round: mid-replay and outside play the frames are blended.
    if (!base || !ahead || ahead.tick !== timing.newer.logTick)
      return undefined;
    const now = performance.now(),
      revision = timing.revision ?? 0;
    return smoother.apply(
      forward(
        ahead,
        base,
        `${revision}:${ahead.game}:${ahead.tick}`,
        leadClock(ticksAhead(timing), timing.newer.logTick, now),
      ),
      { revision, ...ahead },
      now,
      timing.newer.ships.indexOf(viewer.me),
    );
  };

  return picture;
}

function createSceneLoop(game: Phaser.Game) {
  let stopped = false;
  function updateLoop(controller: Model["controller"]) {
    // A controller draws nothing: the TV shows the arena and plays its sounds. The round scene sleeps and the game
    // stops drawing frames (no scene is no work, but still a canvas redrawn sixty times a second on a phone's
    // battery); both wake together if this device is ever in the arena again.
    const scene = game.scene.getScene(RoundScene.KEY);
    if (controller) {
      if (scene?.sys.isActive()) game.scene.sleep(RoundScene.KEY);
      if (!stopped && game.loop.running) {
        game.loop.sleep();
        stopped = true;
      }
      return;
    }
    if (stopped) {
      game.loop.wake();
      stopped = false;
    }
    if (scene?.sys.isSleeping()) game.scene.wake(RoundScene.KEY);
  }
  return {
    updateLoop,
    get stopped() {
      return stopped;
    },
  };
}

export function createRoomScene({
  game,
  audio,
  viewer,
  runtime,
  dead,
}: RoomScene) {
  // `looks` is the round scene's, kept up to date in place: it reads them when a round starts.
  const looks: PlayerLook[] = [];
  const picture = createPicture(runtime, viewer);
  let source: OnlineSource | undefined;
  const loop = createSceneLoop(game);
  function start(next: View, controller: Model["controller"] | undefined) {
    // A controller never needs the arena; a page that drew it and then took a seat puts it to sleep (`render`).
    if (!next.world || source || controller) return;
    source = new OnlineSource(
      () => runtime().frameTiming(),
      () => viewer.me,
      next.world,
      picture,
    );
    publishProbe(source);
    game.scene.start(RoundScene.KEY, { source, players: looks });
    const attach = () => {
      if (!dead()) audio.attachRound(game.scene.getScene(RoundScene.KEY)!);
    };
    if (game.isRunning) attach();
    else game.events.once("ready", attach);
  }
  return {
    looks,
    updateLoop: loop.updateLoop,
    start,
    get source() {
      return source;
    },
    get stopped() {
      return loop.stopped;
    },
  };
}
