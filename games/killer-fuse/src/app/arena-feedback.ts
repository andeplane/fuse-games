import type { Frame } from "fuse-netcode";
import { type View } from "../online/index.js";
import { buttonLabel } from "./briefing.js";
import { highlightUntil, type UnitSnap } from "./highlight.js";
import { type PageModel } from "./presenter.js";
import type { GameRoom } from "./room.js";

export function createArenaFeedback(game: GameRoom) {
  function showLocalUnit(frame: Frame<View>, next: PageModel) {
    const kind = frame.world?.units[next.arena.localSlot]?.kind;
    game.arena.flap.textContent = buttonLabel(kind);
    // Workers have no sword.
    game.arena.strike.hidden = kind === undefined || kind === "worker";
    const unit = frame.world?.units[next.arena.localSlot],
      snap: UnitSnap | undefined = unit && {
        game: `${frame.matchId}:${frame.round}`,
        live: frame.stage === "running" && frame.logTick >= frame.startAt,
        dead: unit.dead,
        kind: unit.kind,
        speed: unit.speed,
      };
    game.match.highlightEnd = highlightUntil(
      game.match.lastSnap,
      snap,
      performance.now(),
      game.match.highlightEnd,
    );
    game.match.lastSnap = snap;
  }

  function syncArenaAudio(frame: Frame<View>, next: PageModel) {
    // The music follows the room: the lobby track until a game starts, then the map's, then the set's ending.
    const mine = next.arena.localSlot;
    game.sound.music.show({
      stage: frame.stage,
      mapId: frame.world?.map.id,
      outcome:
        frame.stage === "over" && mine >= 0
          ? mine % 2 === frame.winner
            ? "won"
            : "lost"
          : undefined,
    });
    game.layout.driver.update({
      names: next.arena.names,
      localSlot: next.arena.localSlot,
      muted: game.sound.effectsMuted(),
      highlight: performance.now() < game.match.highlightEnd,
      // A music file takes the synthesised bed's place rather than playing over it.
      bed: false,
    });
    game.layout.driver.feed(frame, next.layout === "arena");
  }
  return { showLocalUnit, syncArenaAudio };
}
