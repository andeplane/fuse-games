import {
  BATTLE_MODE,
  RULES,
  SCORE_MODE,
  type Library,
} from "../engine/index.js";
import { SONGS_DATA } from "../songs.js";
import { bestText } from "./presenter.js";
import { bestRating } from "./session.js";
import { createSongLoader } from "./song-load.js";
import { createSongPreview } from "./song-preview.js";
import { PREVIEW_CLIPS } from "./previews-data.js";
import { createSongPicker, type SongPickerOptions } from "./song-picker.js";
import { coverPath } from "./covers.js";
import { packsOf } from "./packs.js";
import { BASE, store, names, songStore, audio } from "./page-services.js";

/** Site files, external HTTPS audio (with CORS), or a file the player loaded. */
const songUrl = (path: string) =>
  /^(blob:|https?:)/.test(path) ? path : `${BASE}${path}`;
/** A song that exists only on this page: a loaded simfile. */
export const localSong = (id: string) => id === CUSTOM;
/** A song's cover image, for the songs that ship with one. */
export const coverUrl = (song: { id: string }): string | undefined => {
  const path = coverPath(song.id);
  return path && `${BASE}${path}`;
};

/** The id a loaded simfile's song goes by. */
export const CUSTOM = "custom";
/** Called when what a song select shows about the songs' audio has changed. */
let refreshLandingAudio: (() => void) | undefined;

export function onAudioChange(refresh: (() => void) | undefined) {
  refreshLandingAudio = refresh;
}
/** The library the songs on screen are from: the bundled one, or it with the player's own file. */
let songLibrary: Library | undefined;
/** Which songs this device has the audio of, for the page's whole life: the song selects and the room share it. */
export const songs = createSongLoader({
  now: () => performance.now(),
  url: (id) => {
    const info = songLibrary?.song(id);
    return info && songUrl(info.audio);
  },
  load: async (url, progress) => {
    const unsubscribe = songStore.subscribe(url, progress);
    try {
      return await audio.loadSong(url);
    } finally {
      unsubscribe();
    }
  },
  enabled: () => !audio.forcedMute,
  hasClock: () => audio.clock() !== undefined,
  local: localSong,
  changed: () => refreshLandingAudio?.(),
});
/** The songs of `library` are the ones on screen: the ones downloaded on an earlier visit are marked so. */
export function useLibrary(library: Library): void {
  songLibrary = library;
  void songStore.stored().then((urls) => {
    const have = new Set(urls);
    songs.stored(
      library.songs
        .filter((info) =>
          have.has(new URL(songUrl(info.audio), location.href).href),
        )
        .map((info) => info.id),
    );
  });
}
export interface Choice {
  song: string;
  chart: number;
  mode: number;
}
/** What this device plays next: the link's choice, else the one played last, else the first song on Medium. */
export function chosen(library: Library): Choice {
  const query = new URLSearchParams(location.search);
  const song =
    [query.get("song"), store.getItem(names.song)].find(
      (id) => !!id && !!library.song(id),
    ) ??
    library.songs[0]?.id ??
    "";
  const charts = library.song(song)?.charts.length ?? 1;
  const raw = Number(query.get("chart") ?? store.getItem(names.chart) ?? 1);
  const chart = Math.min(
    Number.isInteger(raw) && raw >= 0 ? raw : 1,
    charts - 1,
  );
  const mode =
    Number(query.get("mode") ?? store.getItem(names.mode)) === BATTLE_MODE
      ? BATTLE_MODE
      : SCORE_MODE;
  return { song, chart, mode };
}
export function remember(choice: Choice): void {
  if (!localSong(choice.song)) store.setItem(names.song, choice.song);
  store.setItem(names.chart, String(choice.chart));
  store.setItem(names.mode, String(choice.mode));
}
const FNV_OFFSET_BASIS = 2166136261;
const FNV_PRIME = 16777619;
const localScoreVersions = new Map(
  SONGS_DATA.map((source) => {
    let hash = FNV_OFFSET_BASIS;
    for (const character of source.ssc)
      hash = Math.imul(hash ^ character.charCodeAt(0), FNV_PRIME);
    return [source.id, `${RULES}:${hash >>> 0}`] as const;
  }),
);
export const bestKey = (library: Library, song: string, chart: number) => {
  // A player's own file keeps no best: every loaded file would share the one key.
  const info = localSong(song) ? undefined : library.song(song)?.charts;
  const picked = info?.[Math.min(chart, info.length - 1)];
  return picked
    ? names.best(
        song,
        `${picked.name.toLowerCase()}:${localScoreVersions.get(song)}`,
      )
    : undefined;
};
export const bestLookup =
  (library: Library) => (song: string, chart: number) => {
    const key = bestKey(library, song, chart);
    const rating = key ? bestRating(store, key) : undefined;
    return rating === undefined ? undefined : bestText(rating);
  };

/** A song other than `current`, any of them as likely as the next: what RANDOM SONG picks. */
export function randomSong(
  library: Library,
  current: string,
): string | undefined {
  const others = library.songs.filter(
    (song) => song.id !== current && song.id !== CUSTOM,
  );
  return others[Math.floor(Math.random() * others.length)]?.id;
}
/** The song select's music: the chosen song on the shared radio, a moment after the choice settles. */
export function createPreview(library: Library) {
  return createSongPreview(library, {
    clip: (id) => PREVIEW_CLIPS.find((clip) => clip.id === id)?.url,
    enabled: () => !audio.forcedMute,
    fetch: (url) => songStore.fetch(url),
    objectUrl: (bytes) =>
      URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" })),
    revoke: (url) => URL.revokeObjectURL(url),
    play: (song, url) => {
      audio.setSongs([{ id: song.id, title: song.title, path: url }], BASE);
      audio.startMusic();
    },
    resume: () => audio.startMusic(),
    stop: () => audio.stopMusic(),
    schedule: (run, ms) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
  });
}

export function libraryPicker(
  library: Library,
  controls: Pick<
    SongPickerOptions,
    "onSong" | "onChart" | "onMode" | "tools" | "onPlay"
  >,
) {
  return createSongPicker({
    document,
    songs: library.songs,
    best: bestLookup(library),
    audio: songs.status,
    cover: coverUrl,
    packs: packsOf(library.songs, CUSTOM),
    ...controls,
  });
}
