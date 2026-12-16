import type {
  AudioLike,
  AudioPrefs,
  ClockedSong,
  GainLike,
  GameAudio,
  GameAudioDependencies,
  MusicElement,
  Song,
} from "./game-audio.js";
interface Playlist {
  songs: readonly Song[];
  baseUrl: string;
  songIndex: number;
  song: Song | undefined;
  failures: number;
  element: MusicElement | undefined;
  wantMusic: boolean;
}
interface PlaylistOutput {
  prefs: AudioPrefs;
  ensure(): AudioLike | undefined;
  readonly musicBus: GainLike | undefined;
  readonly duckBus: GainLike | undefined;
  audible(): boolean;
  clocked: Set<ClockedSong>;
}
function playlistSource(
  deps: GameAudioDependencies,
  output: PlaylistOutput,
  tracks: Playlist,
) {
  const { ensure, clocked, audible } = output;
  const loadSong = () => {
    const audio = ensure();
    const { musicBus, duckBus } = output;
    if (!audio || !musicBus || !duckBus || tracks.songs.length === 0) return;
    const next = tracks.songs[tracks.songIndex % tracks.songs.length]!;
    if (!tracks.element) {
      tracks.element = deps.createElement();
      tracks.element.preload = "none";
      audio.createMediaElementSource(tracks.element).connect(duckBus);
    }
    tracks.song = next;
    tracks.element.loop = tracks.songs.length === 1;
    tracks.element.src = /^(https?:|blob:)/.test(next.path)
      ? next.path
      : tracks.baseUrl + next.path;
    tracks.element.onended = () => {
      tracks.songIndex = (tracks.songIndex + 1) % tracks.songs.length;
      loadSong();
      playSong();
    };
    // A song that will not load is skipped once, then the music stays quiet rather than looping on errors.
    tracks.element.onerror = () => {
      if (tracks.element && tracks.failures++ < tracks.songs.length - 1) {
        tracks.songIndex = (tracks.songIndex + 1) % tracks.songs.length;
        loadSong();
        playSong();
      }
    };
  };
  const playSong = () => {
    if (!tracks.element || !audible() || !tracks.wantMusic || clocked.size > 0)
      return;
    void tracks.element.play().then(
      () => {
        tracks.failures = 0;
      },
      () => {
        // Blocked or missing: the next key or touch tries again through unlock().
      },
    );
  };
  return { loadSong, playSong };
}
export function loopingMusic(
  deps: GameAudioDependencies,
  output: PlaylistOutput,
) {
  const { prefs, clocked, audible } = output;
  const tracks: Playlist = {
    songs: [],
    baseUrl: "/",
    songIndex: 0,
    song: undefined,
    failures: 0,
    element: undefined,
    wantMusic: false,
  };
  const { loadSong, playSong } = playlistSource(deps, output, tracks);
  const syncMusic = () => {
    if (!tracks.wantMusic || prefs.music <= 0 || clocked.size > 0) {
      tracks.element?.pause();
      return;
    }
    if (!audible()) {
      tracks.element?.pause();
      return;
    }
    if (!tracks.element) loadSong();
    playSong();
  };
  const controls: Pick<
    GameAudio,
    "setSongs" | "nowPlaying" | "startMusic" | "stopMusic" | "nextSong"
  > = {
    setSongs(next, base) {
      tracks.songs = next;
      tracks.baseUrl = base.endsWith("/") ? base : `${base}/`;
      tracks.songIndex = tracks.songs.length
        ? Math.floor(deps.random() * tracks.songs.length)
        : 0;
      tracks.song = undefined;
      tracks.failures = 0;
      if (tracks.element) {
        tracks.element.pause();
        tracks.element.onended = tracks.element.onerror = null;
        tracks.element = undefined;
      }
      syncMusic();
    },
    get nowPlaying() {
      return tracks.song;
    },
    startMusic() {
      tracks.wantMusic = true;
      syncMusic();
    },
    stopMusic() {
      tracks.wantMusic = false;
      tracks.element?.pause();
    },
    nextSong() {
      if (tracks.songs.length === 0) return;
      tracks.songIndex = (tracks.songIndex + 1) % tracks.songs.length;
      tracks.failures = 0;
      if (tracks.element) {
        tracks.element.pause();
        loadSong();
      }
      syncMusic();
    },
  };
  return {
    controls,
    syncMusic,
    pause: () => tracks.element?.pause(),
    unlock(hidden: boolean) {
      // iOS only lets a song start inside the gesture itself, so it starts now; the bus stays silent until the
      // context resumes.
      if (
        tracks.wantMusic &&
        prefs.music > 0 &&
        !prefs.muted &&
        !hidden &&
        clocked.size === 0
      ) {
        if (!tracks.element) loadSong();
        void tracks.element?.play().catch(() => undefined);
      }
    },
  };
}
