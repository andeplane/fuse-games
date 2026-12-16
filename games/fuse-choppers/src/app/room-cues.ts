import { type View } from "../online/game.js";
import { effectKey } from "../render/scene.js";
import { type Model } from "./presenter.js";
import type { FlightRoom } from "./room.js";

function watchEffects(host: FlightRoom) {
  const { viewer, sfx } = host;
  const heard = new Set<string>();
  let lastSeed = -1;
  function playFlightEffects(world: NonNullable<View["world"]>) {
    if (world.seed !== lastSeed) {
      lastSeed = world.seed;
      heard.clear();
      for (const fx of world.fx) heard.add(effectKey(fx));
    }
    // Keyed by what happened, not by id: a rollback that renumbers effects does not replay their sounds.
    for (const fx of world.fx)
      if (!heard.has(effectKey(fx))) {
        heard.add(effectKey(fx));
        sfx.play(fx.kind);
      }
    const mySlot = world.choppers.find((c) => c.id === viewer.me)?.slot;
    for (const bullet of world.bullets)
      if (!heard.has(`shot:${bullet.id}`)) {
        heard.add(`shot:${bullet.id}`);
        if (bullet.slot === mySlot) sfx.play("shot");
      }
    if (heard.size > 2000) heard.clear();
  }

  return playFlightEffects;
}
export function flightCues(host: FlightRoom) {
  const { sfx } = host;
  // ---- sounds ----
  const playFlightEffects = watchEffects(host);
  let lastBanner = "";
  function playBannerCue(next: Model) {
    const title = next.banner?.title ?? "";
    if (title !== lastBanner) {
      if (["3", "2", "1"].includes(title)) sfx.play("count");
      else if (title === "GO!") sfx.play("go");
      else if (title.includes("WINS")) sfx.play("crown");
      lastBanner = title;
    }
  }

  function listen(view: View, next: Model) {
    const world = view.world;
    if (!world) return;
    playFlightEffects(world);
    playBannerCue(next);
  }

  return listen;
}
