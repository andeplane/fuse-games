import {
  RESTART_THRESHOLD,
  followingTrack,
  precedingTrack,
  radioQueue,
  togglePlaylistTrack,
  trackById,
  type RadioSource,
  type RadioState,
  type TrackId,
} from "./radio.js";
import type { GameSynth, RadioChoices, RadioSave } from "./audio-director.js";

/** Queue, playhead and persisted radio choices. The game supplies the synth and decides when playback may start. */
export class RadioPlayback {
  protected playing = false;
  private background = false;
  /** Path handed to the synth, or '' while no track is playing. */
  private musicPath = "";
  private readonly listeners = new Set<() => void>();
  /** Last known length of the current track, kept while it is paused so lock-screen scrubbers do not reset. */
  private knownDuration?: number;
  constructor(
    protected readonly synth: GameSynth,
    private readonly radio: RadioState,
    private readonly persist: (
      state: Readonly<RadioState>,
      kind: RadioSave,
    ) => void,
  ) {}
  get state(): Readonly<RadioState> {
    return this.radio;
  }
  get trackTitle(): string {
    return trackById(this.radio.track).title;
  }
  /** Live position while a track plays, otherwise the point it resumes from. */
  position(): number {
    return (
      (this.musicPath ? this.synth.position() : undefined) ??
      this.radio.position
    );
  }
  duration(): number | undefined {
    const live = this.musicPath ? this.synth.duration() : undefined;
    if (live !== undefined) this.knownDuration = live;
    return live ?? this.knownDuration;
  }
  /** True only while the media element is audibly playing this radio's track, whatever the effects context is doing. */
  audible(): boolean {
    return this.musicPath !== "" && this.synth.audible();
  }
  /** Called after every radio or mute change, so a panel can redraw. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  /** Plays music with no match attached, so the landing page and a room that has not connected yet still have a soundtrack. */
  playBackground(): void {
    this.background = true;
    this.playing = true;
    this.update();
  }
  /** Restarts background music after something stopped it; a match instead resumes from its next snapshot. */
  resume(): void {
    if (this.background) this.playBackground();
  }
  /** Next track, wrapping; also the old Next tune. */
  nextTrack(): void {
    this.select(followingTrack(this.radio, "next")!, this.radio.paused);
  }
  /** Restarts the song, or goes back a track when it has only just started. */
  previousTrack(): void {
    this.select(
      this.position() > RESTART_THRESHOLD
        ? this.radio.track
        : precedingTrack(this.radio),
      this.radio.paused,
    );
  }
  play(id: TrackId, source?: RadioSource): void {
    if (source) this.radio.source = source;
    this.select(id);
  }
  togglePause(): void {
    this.radio.paused = !this.radio.paused;
    this.update();
    this.changed();
  }
  /** Called by the synth when a track plays to its end: loop song repeats it, an unlooped playlist stops. */
  trackEnded(): void {
    // Disarm the finished track first: otherwise the next gesture's unlock would replay it under a paused radio.
    this.synth.pauseMusic();
    this.musicPath = "";
    const following = followingTrack(this.radio, "ended");
    if (following) this.select(following);
    else this.select(radioQueue(this.radio)[0]!, true);
  }
  /**
   * The OS paused the element itself (headphones out, another app took audio, a car's stop button): the radio
   * follows, disarming the track so the next tap on the page or a returning tab does not start it again.
   */
  mediaPaused(): void {
    if (this.radio.paused || !this.musicPath) return;
    this.radio.position = this.position();
    this.radio.paused = true;
    this.synth.pauseMusic();
    this.musicPath = "";
    this.changed();
  }
  /** The OS resumed the element itself (a lock-screen or car play the page did not handle): the radio follows. */
  mediaResumed(): void {
    if (!this.radio.paused) return;
    this.radio.paused = false;
    this.update();
    this.changed();
  }
  setLoopSong(loop: boolean): void {
    this.radio.loopSong = loop;
    this.changed();
  }
  setLoopPlaylist(loop: boolean): void {
    this.radio.loopPlaylist = loop;
    this.changed();
  }
  setSource(source: RadioSource): void {
    this.radio.source = source;
    this.changed();
  }
  togglePlaylist(id: TrackId): void {
    this.radio.playlist = togglePlaylistTrack(this.radio.playlist, id);
    this.changed();
  }
  /** Takes choices another tab saved, leaving what this tab plays alone; nothing is written back. */
  adoptChoices(choices: RadioChoices): void {
    this.radio.loopSong = choices.loopSong;
    this.radio.loopPlaylist = choices.loopPlaylist;
    this.radio.source = choices.source;
    this.radio.playlist = [...choices.playlist];
    this.emit();
  }
  /** Records the live position so the next page load resumes from it. */
  save(): void {
    this.radio.position = this.position();
    this.persist(this.radio, "position");
  }
  protected stopPlayback() {
    this.playing = false;
    this.musicPath = "";
    this.synth.stop();
  }
  /**
   * Hands the radio's track to the synth as soon as something wants music, unlocked or not, and is safe to call
   * every frame. The synth retries a refused track inside every later gesture; waiting for an unlock here meant
   * the first tap on a phone only unlocked, and a second one was needed to play.
   */
  update(): void {
    if (this.radio.paused) {
      if (this.musicPath) {
        this.radio.position = this.position();
        this.synth.pauseMusic();
        this.musicPath = "";
      }
      return;
    }
    if (!this.playing) return;
    const { path } = trackById(this.radio.track);
    if (path !== this.musicPath) {
      this.musicPath = path;
      this.synth.music(path, this.radio.position);
    }
  }
  private select(id: TrackId, paused = false): void {
    if (this.musicPath) {
      this.synth.pauseMusic();
      this.musicPath = "";
    }
    this.radio.track = id;
    this.radio.position = 0;
    this.radio.paused = paused;
    this.knownDuration = undefined;
    this.update();
    this.changed();
  }
  private changed(): void {
    this.radio.position = this.position();
    this.persist(this.radio, "all");
    this.emit();
  }
  protected emit(): void {
    for (const listener of this.listeners) listener();
  }
}
