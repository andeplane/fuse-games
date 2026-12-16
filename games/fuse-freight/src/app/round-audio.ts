import { type View } from "../online/game.js";
import { effectKey } from "../render/scene.js";
import { type Cue, type Mood } from "./audio.js";
import { type Model } from "./presenter.js";
import type { GameRoom } from "./depot-room.js";
import { audio } from "./page-services.js";

export function createRoundAudio(game: GameRoom) {
  // ---- sounds ----
  const trainAudio = createTrainAudio(game);
  let lastBanner = "",
    lastFull = false,
    lastPhase = "",
    first = true;
  function syncArrival(view: View, next: Model) {
    // A page that arrives mid-round (a reload, a late join) starts from what it sees, without a fanfare for it.
    const arriving = first;
    first = false;
    if (arriving && view.world) {
      trainAudio.reset(view.world);
      lastPhase = `${view.round}:${view.world.phase}`;
      lastBanner = next.banner?.title ?? "";
      lastFull = next.cards.find((c) => c.you)?.full ?? false;
    }
  }

  function playRoundCues(
    world: NonNullable<View["world"]>,
    view: View,
    next: Model,
  ) {
    const full = next.cards.find((c) => c.you)?.full ?? false;
    if (full && !lastFull) audio.play("full");
    lastFull = full;
    const phase = `${view.round}:${world.phase}`;
    if (phase !== lastPhase) {
      if (world.phase === "outro") audio.play("whistle");
      lastPhase = phase;
    }
    const title = next.banner?.title ?? "";
    if (title !== lastBanner) {
      announce(title);
      lastBanner = title;
    }
  }

  function listen(view: View, next: Model) {
    syncArrival(view, next);
    syncRoundMusic(view, next);
    const world = view.world;
    if (!world) return;
    trainAudio.play(world);
    playRoundCues(world, view, next);
  }
  return { listen };
}

function syncRoundMusic(view: View, next: Model) {
  const mood: Mood =
    view.stage === "running" && view.world?.phase === "play"
      ? next.urgent
        ? "final"
        : "round"
      : "menu";
  audio.mood(mood);
}

function announce(title: string) {
  if (["3", "2", "1"].includes(title)) audio.play("count");
  else if (title === "GO!") audio.play("go");
  else if (title.includes("SECONDS LEFT")) audio.play("final");
  else if (title.includes("WINS") || title.startsWith("SHARED"))
    audio.play("win");
}
function createTrainAudio(game: GameRoom) {
  const heard = new Set<string>();
  let lastSeed = -1;
  function reset(world: NonNullable<View["world"]>) {
    lastSeed = world.seed;
    heard.clear();
    for (const fx of world.fx) heard.add(effectKey(fx));
  }
  function playTrainEffects(world: NonNullable<View["world"]>) {
    if (world.seed !== lastSeed) reset(world);
    // Keyed by what happened, not by id: a rollback that renumbers effects does not replay their sounds.
    for (const fx of world.fx)
      if (!heard.has(effectKey(fx))) {
        heard.add(effectKey(fx));
        // A driver's device pings for its own cargo and wall knocks only; the shared screen and watchers, which
        // drive nothing, hear every train's pick-ups. Cuts, deliveries and bumps always sound; new carts never do.
        const own = world.trains.find(
          (t) => t.id === game.access.viewer.me,
        )?.slot;
        if (fx.kind === "spawn") continue;
        if (fx.kind === "collect" && own !== undefined && fx.slot !== own)
          continue;
        if (fx.kind === "wall" && fx.slot !== own) continue;
        audio.play(fx.kind as Cue);
      }
    if (heard.size > 2000) heard.clear();
  }

  return { reset, play: playTrainEffects };
}
