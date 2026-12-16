import { CITY, type MapPoint } from "../game/index.js";
import { drawBoard, type BoardFrame } from "./board.js";
import { BURST } from "./ambience.js";
import { centreOn, clampCamera, easeCamera, walkerAt } from "./layout.js";
import { boardModel } from "./presenter.js";
import type { TownScreen, Driver } from "./screen.js";
/** Where this device's player is on the map this frame (or undefined: nobody plays here). */
function myPoint(town: TownScreen, frame: BoardFrame): MapPoint | undefined {
  const me = frame.players.find((player) => player.you);
  if (!me) return undefined;
  const key = `${me.id}:${me.dest}`;
  if (key !== town.viewport.followKey) {
    // A new walk, or a new turn: the camera picks this player up again.
    if (me.dest >= 0 || !town.viewport.followKey.startsWith(`${me.id}:`))
      town.viewport.follow = true;
    town.viewport.followKey = key;
  }
  return walkerAt(
    frame.before.get(me.id) ?? me.pos,
    me.pos,
    me.dest >= 0 ? me.dest : me.inside,
    frame.fraction,
  ).at;
}
function moveCamera(town: TownScreen, frame: BoardFrame, now: number) {
  const view = town.viewport.view!;
  const mine = myPoint(town, frame);
  const middle: MapPoint = [CITY.map.width / 2, CITY.map.height / 2];
  if (!town.viewport.camera)
    town.viewport.camera = centreOn(view, mine ?? middle);
  else if (town.tour.tourAt)
    town.viewport.camera = easeCamera(
      town.viewport.camera,
      centreOn(view, town.tour.tourAt),
      Math.min(0.1, (now - (town.viewport.lastFrame || now)) / 1000),
    );
  else if (town.viewport.follow && mine && !town.viewport.press?.dragged)
    town.viewport.camera = easeCamera(
      town.viewport.camera,
      centreOn(view, mine),
      Math.min(0.1, (now - (town.viewport.lastFrame || now)) / 1000),
    );
  town.viewport.camera = clampCamera(view, town.viewport.camera);
  town.viewport.lastFrame = now;
  return town.viewport.camera;
}
function createDaylightAndArrivals(calm: boolean) {
  // Who is in which place, to burst a ring when someone walks in (not on the first frame, or a new turn's).
  const insideSeen = new Map<string, number>();
  let arrivals: { id: string; at: number }[] = [];
  const noticeArrivals = (frame: BoardFrame, now: number) => {
    for (const player of frame.players) {
      const was = insideSeen.get(player.id);
      if (was !== undefined && was < 0 && player.inside >= 0 && !calm)
        arrivals.push({ id: player.id, at: now });
      insideSeen.set(player.id, player.inside);
    }
    arrivals = arrivals.filter((one) => now - one.at < BURST * 1000);
  };
  // The week's light eases to its target, so a new week (or the next player's turn) dawns instead of snapping.
  let daylight = 1,
    daylightAt = 0;
  const easeDaylight = (target: number, now: number) => {
    const dt = daylightAt ? Math.min(0.1, (now - daylightAt) / 1000) : 1;
    daylightAt = now;
    daylight =
      calm || dt >= 1
        ? target
        : daylight + (target - daylight) * Math.min(1, dt * 4);
    return daylight;
  };
  return {
    easeDaylight,
    noticeArrivals,
    get arrivals() {
      return arrivals;
    },
  };
}
export function startTownFrames(town: TownScreen) {
  const started = performance.now();
  // Reduced motion: the board keeps still (no drifting clouds, twinkling water or marching route).
  const calm =
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;
  const weather = createDaylightAndArrivals(calm);
  function interpolate(timing: NonNullable<ReturnType<Driver["frameTiming"]>>) {
    const { newer, older } = timing;
    const span = older ? newer.tick - older.tick : 0;
    const before = new Map<string, number>();
    // Where everyone was drawn in the older frame (a replayed week included), to walk smoothly from there.
    for (const player of boardModel(older ?? newer, town.viewer).players)
      before.set(player.id, player.pos);
    const now = performance.now();
    const frame: BoardFrame = {
      ...boardModel(newer, town.viewer),
      before,
      fraction: span > 0 ? (timing.tick - older!.tick) / span : 1,
      time: (now - started) / 1000,
      hover: town.viewport.hover,
      daylight: weather.easeDaylight(
        town.actions.model?.hud ? 1 - town.actions.model.hud.ring : 1,
        now,
      ),
    };
    weather.noticeArrivals(frame, now);
    frame.arrivals = weather.arrivals.map((one) => ({
      id: one.id,
      age: (now - one.at) / 1000,
    }));
    return { frame, now };
  }
  function frameLoop(): void {
    if (!town.viewport.running) return;
    requestAnimationFrame(frameLoop);
    if (
      town.surface.game.hidden ||
      !town.surface.game.isConnected ||
      town.surface.game.getClientRects().length === 0
    )
      return;
    town.viewport.resize();
    town.status.tickCash(performance.now());
    const timing = town.driver().frameTiming();
    if (!timing || !town.viewport.view) return;
    const { frame, now } = interpolate(timing);
    const camera = moveCamera(town, frame, now);
    town.surface.context.setTransform(
      town.viewport.ratio,
      0,
      0,
      town.viewport.ratio,
      0,
      0,
    );
    drawBoard(
      town.surface.context,
      town.viewport.view,
      camera,
      frame,
      town.art,
      town.viewport.ratio,
      {
        debug: Boolean(town.options.debugRoads),
        calm,
      },
    );
    if (town.tour.tour) town.tour.placeTourSpot();
    // With `?debug-roads`, the camera is readable from the page too, so a browser test can tap a building.
    if (town.options.debugRoads)
      town.surface.game.dataset.camera = `${camera.x},${camera.y},${town.viewport.view.scale}`;
  }
  requestAnimationFrame(frameLoop);
}
