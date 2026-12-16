import type { Song } from "./catalog.js";
export type MusicMedia = Pick<
  HTMLAudioElement,
  "src" | "volume" | "play" | "pause" | "load" | "onended" | "onerror"
> &
  Partial<
    Pick<
      HTMLAudioElement,
      | "currentTime"
      | "duration"
      | "paused"
      | "ended"
      | "readyState"
      | "onloadedmetadata"
      | "onpause"
      | "onplay"
      | "removeAttribute"
    >
  >;
export interface MusicOptions {
  base?: string;
  muted?: boolean;
  playOnUnlock?: boolean;
  createMedia?: () => MusicMedia;
  /** A richer host may own its queue and OS media controls. */
  onEnded?: () => void;
  onPause?: () => void;
  onPlay?: () => void;
  retryOnGesture?: boolean;
}
const clampTime = (value: number) =>
  Number.isFinite(value) ? Math.max(0, value) : 0;

/** Own the media element and its event state separately from the host's playlist controls. */
export class Playback {
  private media: MusicMedia | undefined;
  private readonly base: string;
  private unlocked: boolean;
  private muted: boolean;
  private loaded = "";
  private ownPause = false;
  private ownPlay = false;
  private attempt = 0;
  private pendingSeek: number | undefined;
  private readonly listeners = new Set<() => void>();

  index = 0;
  volume = 0.18;
  playing: boolean;
  disposed = false;
  error = "";
  constructor(
    private readonly songs: readonly Song[],
    private readonly options: MusicOptions,
    private readonly advance: () => void,
  ) {
    this.muted = Boolean(options.muted);
    this.playing = Boolean(
      options.playOnUnlock && !options.muted && songs.length,
    );
    this.unlocked = !options.playOnUnlock;
    this.base =
      options.base === "./" || options.base === ""
        ? "../"
        : (options.base ?? "/");
  }

  private path() {
    const path = this.songs[this.index]!.path;
    return /^https?:/.test(path)
      ? path
      : `${this.base.endsWith("/") ? this.base : `${this.base}/`}${path.replace(/^\//, "")}`;
  }

  get position() {
    return this.pendingSeek ?? this.media?.currentTime ?? 0;
  }

  get duration() {
    const duration =
      this.loaded && this.loaded === this.path()
        ? this.media?.duration
        : undefined;
    return duration !== undefined && Number.isFinite(duration)
      ? duration
      : undefined;
  }

  get audible() {
    return Boolean(
      this.playing &&
      !this.muted &&
      this.volume > 0 &&
      this.media &&
      !this.media.paused,
    );
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private changed() {
    for (const listener of this.listeners) listener();
  }

  private pauseMedia() {
    this.attempt++;
    if (this.media?.paused === false) this.ownPause = true;
    this.media?.pause();
  }

  private handlePause() {
    if (this.ownPause) {
      this.ownPause = false;
      return;
    }
    if (this.media?.ended) return;
    if (this.options.onPause) this.options.onPause();
    else {
      this.playing = false;
      this.changed();
    }
  }

  private handlePlay() {
    if (this.muted || this.volume <= 0 || this.disposed) {
      this.ownPlay = false;
      this.pauseMedia();
      return;
    }
    if (this.ownPlay) {
      this.ownPlay = false;
      return;
    }
    if (this.options.onPlay) this.options.onPlay();
    else {
      this.playing = true;
      this.changed();
    }
  }

  private failed(message: string) {
    if (!this.options.retryOnGesture) this.playing = false;
    this.error = message;
    this.changed();
  }

  private bindMedia() {
    const media = (this.options.createMedia ?? (() => new Audio()))();
    this.media = media;
    media.onended = () => {
      if (this.playing) (this.options.onEnded ?? this.advance)();
    };
    media.onpause = () => this.handlePause();
    media.onplay = () => this.handlePlay();
    media.onerror = () => {
      if (this.disposed) return;
      this.pauseMedia();
      this.loaded = "";
      this.failed("Track unavailable. Choose another song or retry.");
    };
    media.onloadedmetadata = () => this.applySeek(false);
    return media;
  }

  /** Only an already loaded track can skip a redundant seek. A seek can restart playback on servers without byte ranges. */
  private applySeek(resuming: boolean) {
    const media = this.media;
    if (!media || this.pendingSeek === undefined) return;
    if (
      !resuming ||
      Math.abs((media.currentTime ?? 0) - this.pendingSeek) > 0.5
    ) {
      media.currentTime =
        media.duration !== undefined && Number.isFinite(media.duration)
          ? Math.min(this.pendingSeek, media.duration)
          : this.pendingSeek;
    }
    this.pendingSeek = undefined;
  }

  private start() {
    if (
      !this.unlocked ||
      this.disposed ||
      this.muted ||
      !this.playing ||
      this.volume <= 0 ||
      !this.songs.length
    )
      return;
    const media = this.media ?? this.bindMedia();
    media.volume = this.volume;
    // Browsers normalize src to an absolute URL, so compare against our own selection.
    const source = this.path();
    if (this.loaded !== source) {
      this.loaded = source;
      this.ownPause = this.ownPlay = false;
      media.src = source;
    }
    this.requestPlayback(media);
  }

  private requestPlayback(media: MusicMedia) {
    if (media.paused === false) return;
    if (media.paused === true) this.ownPlay = true;
    const token = ++this.attempt;
    void media.play().then(
      () => {
        if (this.disposed || token !== this.attempt) return;
        this.error = "";
        this.changed();
      },
      () => {
        if (this.disposed || token !== this.attempt) return;
        this.ownPlay = false;
        this.failed("Playback unavailable · retry or next");
      },
    );
  }

  private resumeSelection() {
    if (
      this.media &&
      this.loaded === this.path() &&
      (this.media.readyState ?? 0) >= 1
    )
      this.applySeek(true);
  }

  play(id: string | undefined, position?: number) {
    if (this.disposed || this.options.muted || !this.songs.length) return;
    const next = this.songs.findIndex((song) => song.id === id);
    if (next < 0) return;
    this.unlocked = true;
    const seek = position === undefined ? undefined : clampTime(position);
    if (next !== this.index) {
      this.pauseMedia();
      this.index = next;
      this.pendingSeek = seek ?? 0;
    } else if (seek !== undefined) this.pendingSeek = seek;
    this.playing = true;
    this.error = "";
    this.resumeSelection();
    this.start();
    this.changed();
  }

  pause() {
    if (this.disposed) return;
    this.playing = false;
    this.pauseMedia();
    this.changed();
  }

  select(next: number) {
    this.pauseMedia();
    this.index = next;
    this.pendingSeek = 0;
    this.error = "";
    this.changed();
  }

  unlock() {
    this.unlocked = true;
    this.start();
  }

  setMuted(value: boolean) {
    if (this.options.muted || this.disposed || this.muted === value) return;
    this.muted = value;
    if (this.media) this.media.volume = value ? 0 : this.volume;
    if (value) this.pauseMedia();
    else this.start();
    this.changed();
  }

  setVolume(value: number) {
    if (this.disposed || !Number.isFinite(value)) return;
    this.volume = Math.max(0, Math.min(1, value));
    if (this.media) this.media.volume = this.muted ? 0 : this.volume;
    if (this.volume === 0) this.pauseMedia();
    else this.start();
    this.changed();
  }

  private clearSource() {
    if (!this.media) return;
    if (this.media.removeAttribute) this.media.removeAttribute("src");
    else this.media.src = "";
    this.media.load();
  }

  stop() {
    this.playing = false;
    this.pauseMedia();
    this.loaded = "";
    this.pendingSeek = undefined;
    this.clearSource();
  }

  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    this.pauseMedia();
    const media = this.media;
    if (media) {
      media.onended =
        media.onerror =
        media.onloadedmetadata =
        media.onpause =
        media.onplay =
          null;
      this.clearSource();
    }
    this.listeners.clear();
  }
}
