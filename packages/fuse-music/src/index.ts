import { ALL_SONGS, type Song } from "./catalog.js";
import { Playback, type MusicOptions } from "./playback.js";
export { ALL_SONGS, type Song } from "./catalog.js";
export type { MusicMedia, MusicOptions } from "./playback.js";

/** Lazy streaming player. It owns music only; games retain their effects and UI. */
export function MusicPlayer(
  songs: readonly Song[] = ALL_SONGS,
  options: MusicOptions = {},
) {
  const playback = new Playback(songs, options, () => self.next());
  const self = {
    songs,
    get song() {
      return songs[playback.index];
    },
    get playing() {
      return playback.playing;
    },
    get error() {
      return playback.error;
    },
    get volume() {
      return playback.volume;
    },
    get position() {
      return playback.position;
    },
    get duration() {
      return playback.duration;
    },
    get audible() {
      return playback.audible;
    },
    play(id = songs[playback.index]?.id, position?: number) {
      playback.play(id, position);
    },
    pause() {
      playback.pause();
    },
    select(id: string) {
      if (playback.disposed) return;
      const next = songs.findIndex((song) => song.id === id);
      if (next < 0) return;
      if (playback.playing) self.play(id, 0);
      else playback.select(next);
    },
    next() {
      if (!songs.length || playback.disposed) return;
      self.play(songs[(playback.index + 1) % songs.length]!.id, 0);
    },
    previous() {
      if (!songs.length || playback.disposed) return;
      self.play(
        songs[(playback.index - 1 + songs.length) % songs.length]!.id,
        0,
      );
    },
    unlock() {
      playback.unlock();
    },
    setMuted(value: boolean) {
      playback.setMuted(value);
    },
    setVolume(value: number) {
      playback.setVolume(value);
    },
    subscribe(listener: () => void) {
      return playback.subscribe(listener);
    },
    stop() {
      playback.stop();
    },
    destroy() {
      playback.destroy();
    },
  };
  return self;
}
export type Player = ReturnType<typeof MusicPlayer>;
