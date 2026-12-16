import * as THREE from "three";
import type { WorldView } from "../../engine/view.js";
import { STEPS_PER_SECOND } from "../../engine/view-kit.js";
import type { Cue } from "../cues.js";
import type { Hint, Tag } from "../hud.js";
import type { Theme } from "../looks.js";
import { UNIT, laneZ } from "../stage-kit.js";
import { buildRider, type RiderActor } from "./actors.js";
import {
  buildSurges,
  buildWarden,
  type SurgeCrew,
  type Warden,
} from "./surges.js";
import { release } from "./kit.js";
import { PIT_Y, buildSet, type StageSet } from "./set.js";
import { createSparks } from "./sparks.js";
import { react } from "./stage-effects.js";

function prepareRiders(
  view: WorldView,
  riders: RiderActor[],
  { scene, theme, set }: { scene: THREE.Scene; theme: Theme; set: StageSet },
) {
  const lanes = view.riders.length;
  set.layout(lanes, view.maxHits);
  if (riders.length !== lanes) {
    for (const rider of riders) {
      scene.remove(rider.root);
      release(rider.root);
    }
    riders = view.riders.map((_, slot) => {
      const rider = buildRider(slot, theme);
      scene.add(rider.root);
      return rider;
    });
  }

  return riders;
}
function animateRiders(
  view: WorldView,
  {
    theme,
    riders,
    nowMs,
    dtMs,
    local,
    burst,
  }: {
    theme: Theme;
    riders: RiderActor[];
    nowMs: number;
    dtMs: number;
    local: number;
    burst: ReturnType<typeof createSparks>["burst"];
  },
) {
  const lanes = view.riders.length;
  for (const each of view.riders) {
    const rider = riders[each.slot]!;
    rider.pose(each, view, nowMs, dtMs, each.slot === local);
    if (rider.splash)
      burst({
        x: each.x * UNIT,
        y: PIT_Y + 0.1,
        z: laneZ(each.slot, lanes),
        count: 30,
        color: theme.pit.c,
        speed: 2.6,
        lift: 4.5,
        gravity: 9,
        size: 0.09,
      });
  }
}
function fade(live: number, view: WorldView, dtMs: number) {
  live +=
    ((view.phase === "play" ? 1 : 0) - live) * Math.min(1, dtMs / 160 || 1);

  return live;
}
/** The cast and set change with the theme. Motion and the particle pool last for the full match. */
export function createStageWorld(
  doc: Document,
  random: () => number,
  bump: (amount: number) => void,
) {
  let scene: THREE.Scene;
  let theme: Theme;
  let set: StageSet;
  let surges: SurgeCrew;
  let warden: Warden;
  let riders: RiderActor[] = [];
  const sparks = createSparks(random);

  let flow = 0,
    live = 0;
  function build(nextScene: THREE.Scene, nextTheme: Theme) {
    scene = nextScene;
    theme = nextTheme;
    set = buildSet(theme, doc);
    scene.fog = set.fog;
    scene.add(set.group);
    surges = buildSurges(theme, doc);
    scene.add(surges.group);
    warden = buildWarden(theme);
    scene.add(warden.group);
    riders = [];
    sparks.build(scene, theme);
  }

  function animate(
    view: WorldView,
    cues: readonly Cue[],
    frame: { nowMs: number; dtMs: number; local: number },
  ) {
    const { nowMs, dtMs, local } = frame;
    riders = prepareRiders(view, riders, { scene, theme, set });
    react(cues, view, { theme, riders, warden, burst: sparks.burst, bump });
    flow += view.speed * UNIT * (dtMs / 1000) * STEPS_PER_SECOND;
    live = fade(live, view, dtMs);
    surges.show(view, nowMs, live);
    warden.show(view.boss, nowMs, dtMs);
    tags.length = 0;

    animateRiders(view, {
      theme,
      riders,
      nowMs,
      dtMs,
      local,
      burst: sparks.burst,
    });
    sparks.update(dtMs);
    set.update(
      nowMs,
      dtMs,
      flow,
      view.surges.some((surge) => surge.flips),
    );
  }
  const spot = new THREE.Vector3();
  const tags: Tag[] = [],
    hints: Hint[] = [];

  function project(view: WorldView, camera: THREE.Camera) {
    // Where the flat layer puts its names and arrows.
    camera.updateMatrixWorld();
    for (const each of view.riders) {
      riders[each.slot]!.crown(spot).project(camera);
      tags.push({ slot: each.slot, x: (spot.x + 1) / 2, y: (1 - spot.y) / 2 });
    }
    hints.length = 0;
    surges.each((surge, near, dim) => {
      spot.copy(near).project(camera);
      hints.push({
        kind: surge.kind,
        flips: surge.flips,
        x: (spot.x + 1) / 2,
        y: (1 - spot.y) / 2,
        dim,
      });
    });
  }
  return { build, animate, project, tags, hints };
}
