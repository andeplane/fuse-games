import { backOnEscape, createSubPage, el } from "fuse-ui";
import { SCORE_MODE } from "../engine/index.js";
import { browserCanvas } from "./attract.js";
import { createSongLeaderboards } from "./song-leaderboards.js";
import { type SongBoard, type ScoreEntry } from "../song-scores.js";
import {
  endpoints,
  scoreRequest,
  social,
  debugTiming,
  pairedClock,
  app,
  audio,
  prefs,
  withFlags,
  updatePrefs,
} from "./page-services.js";
import { header } from "./page-header.js";

/** From the menu to the Timing screen without leaving the page, so the click that asked for it lets the tick out. */
export function openTiming(): void {
  history.pushState(null, "", withFlags(endpoints.appUrl("?timing")));
  window.addEventListener("popstate", () => location.reload());
  audio.unlock();
  timing();
}

export function songHighscores(): void {
  document.body.classList.add("fm-highscores-page");
  const scores = createSongLeaderboards(
    {
      catalog: async () =>
        ((await scoreRequest("")) as { songs: SongBoard[] }).songs,
      leaderboard: async (song, chart) =>
        (
          (await scoreRequest(
            `?song=${encodeURIComponent(song)}&chart=${chart}`,
          )) as { players: ScoreEntry[] }
        ).players,
    },
    document,
    {
      openPlayer: social.openPlayer,
      playHref: (song, chart) =>
        withFlags(
          endpoints.appUrl(
            `?solo=1&song=${encodeURIComponent(song)}&chart=${chart}&mode=${SCORE_MODE}`,
          ),
        ),
      onViewChange: (song) => {
        page.header.title.textContent = song
          ? "Song leaderboard"
          : "Song highscores";
        page.back.textContent = song ? "All songs" : "Back";
        page.back.setAttribute("aria-label", song ? "All songs" : "Back");
      },
    },
  );
  const page = createSubPage({
    title: "Song highscores",
    backHref: withFlags(endpoints.appUrl()),
    content: [scores.element],
  });
  app.replaceChildren(header(), page.element);
  page.back.onclick = (event) => {
    if (scores.back()) event.preventDefault();
  };
  backOnEscape(page.back);
  window.addEventListener("pagehide", scores.dispose, { once: true });
}

/** The Timing screen ("sync"): thirty seconds of a steady tick, then what to set. No song, no room. */
export function timing(): void {
  const loading = el("p", "Loading…", "fm-connecting");
  const page = createSubPage({
    title: "Sync timing",
    backHref: withFlags(endpoints.appUrl()),
    content: [loading],
  });
  app.replaceChildren(header(), page.element);
  void import("./timing-screen.js").then(({ createTimingScreen }) => {
    const screen = createTimingScreen({
      doc: document,
      win: window,
      audio,
      prefs: () => prefs,
      setPrefs(next) {
        updatePrefs(next);
      },
      now: () => performance.now(),
      createCanvas: browserCanvas,
      bpm: Number(new URLSearchParams(location.search).get("rate")),
      seconds: Number(new URLSearchParams(location.search).get("seconds")),
      details: debugTiming,
      pairing: pairedClock,
    });
    loading.replaceWith(screen.element);
    // After the screen's own keys: Escape stops a run first, and only then goes back.
    backOnEscape(page.back);
    // For smokes and for an agent reading a session: what the panel shows, its log, and where the run is.
    Object.assign(window, {
      fusemania: {
        timing: () => screen.snapshot(),
        timingLog: () => screen.logText(),
        timingState: () => screen.state(),
      },
    });
  });
}
