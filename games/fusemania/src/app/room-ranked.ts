import type { SongRoom } from "./room-screen.js";
import { el, button } from "fuse-ui";
import { setText, scoreRequest } from "./page-services.js";
import { identityToken } from "fuse-ui/browser-account";
import { RULES } from "../engine/index.js";
import { SONGS_DATA } from "../songs.js";
import { RankedRun } from "./ranked-run.js";
import { scoreSource } from "../song-scores.js";
const HEX_RADIX = 16;

export function setupRankedRun(roomApp: SongRoom) {
  const rankedStatus = el("p", "", "fm-ranked-status"),
    rankedRetry = button("RETRY SAVING SCORE");

  rankedStatus.setAttribute("role", "status");

  rankedRetry.hidden = true;

  const refreshRankedStatus = () => {
    setText(rankedStatus, rankedRun.status);
    rankedRetry.hidden = !rankedRun.canRetry;
  };

  const rankedRun = new RankedRun({
    token: identityToken,
    version: async (song) => {
      const source = SONGS_DATA.find((source) => source.id === song);
      if (!source) throw new Error("Custom songs are unranked");
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(scoreSource(RULES, source.ssc, source.id)),
      );
      return Array.from(new Uint8Array(hash), (byte) =>
        byte.toString(HEX_RADIX).padStart(2, "0"),
      ).join("");
    },
    post: scoreRequest,
    inputs: () => roomApp.runtime.scoreInputs(),
    changed: refreshRankedStatus,
  });

  rankedRetry.onclick = () => rankedRun.retry();

  return { rankedStatus, rankedRetry, rankedRun, refreshRankedStatus };
}
