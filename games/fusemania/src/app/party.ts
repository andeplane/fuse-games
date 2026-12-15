import type { PartyAssignment, PartyGameResult } from "fuse-ui/party-game";
import { BATTLE_MODE, SCORE_MODE, type Library } from "../engine/index.js";
import type { Settings } from "../online/game.js";
import type { FusemaniaRuntime } from "../online/runtime.js";

/** Start with short, easy songs from the bundled soundtrack. Every device uses the same chart. */
export function partySongSettings(
  library: Library,
  { pick, round, shared }: Pick<PartyAssignment, "pick" | "round" | "shared">,
): Settings {
  const songs = library.songs
    .filter(
      (song) =>
        song.audio.startsWith("music/") && song.charts[0]?.name === "Easy",
    )
    .sort((a, b) => a.endMs - b.endMs);
  return {
    display: shared,
    song: songs[(round - 1) % songs.length]!.id,
    chart: 0,
    mode: pick.preset === "battle" ? BATTLE_MODE : SCORE_MODE,
    songs: 1,
    random: false,
  };
}

/** The song clock excludes the lobby, audio wait and count-in. Preserve Fusemania's own tiebreaks. */
export function partySongResult(
  runtime: FusemaniaRuntime,
): PartyGameResult | undefined {
  const frame = runtime.confirmedFrame();
  if (frame?.stage !== "over" || frame.world?.phase !== "over") return;
  return {
    elapsedMs: frame.world.ms,
    places: frame.world.players.map(({ id, place }) => ({ id, place })),
  };
}
