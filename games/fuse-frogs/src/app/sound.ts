import type { GameAudio } from "fuse-ui/game-audio";

/**
 * Fuse Frogs' sounds: a small original synth on the page's shared effects bus, so the header's mute, the effects
 * volume and `?mute` apply to every one of them. Nothing here is a recording.
 */
export interface FrogSounds {
  /** A frog changed colour under a finger: soft and short, it plays many times a second. */
  flip(): void;
  /** A swarm glows as one: a bright rising note, a little higher as the run goes on. */
  clear(swarm: number): void;
  /** One second of a room's 3-2-1. */
  count(): void;
  go(): void;
  /** Each of the clock's last seconds. */
  warn(): void;
  /** The clock ran out. */
  over(): void;
}

/** The two calls the sounds need, so a test can hear them without Web Audio. */
export type SoundBus = Pick<GameAudio, "tone" | "jingle">;

export function createFrogSounds(audio: SoundBus): FrogSounds {
  return {
    flip: () =>
      audio.tone({
        frequency: 1250,
        duration: 0.035,
        type: "triangle",
        volume: 0.03,
        slide: 0.75,
      }),
    clear(swarm) {
      // Up a semitone a swarm, back down after an octave and a half, so a long run never climbs out of hearing.
      const step = Math.max(0, swarm - 1) % 18;
      const base = 523.25 * 2 ** (step / 12);
      audio.jingle([base, base * 1.26, base * 1.5], 45, {
        type: "triangle",
        volume: 0.05,
        duration: 0.12,
      });
    },
    count: () =>
      audio.tone({
        frequency: 440,
        duration: 0.12,
        type: "square",
        volume: 0.035,
      }),
    go: () =>
      audio.tone({
        frequency: 880,
        duration: 0.25,
        type: "square",
        volume: 0.04,
      }),
    warn: () =>
      audio.tone({
        frequency: 700,
        duration: 0.05,
        type: "sine",
        volume: 0.035,
      }),
    over: () =>
      audio.jingle([659, 523, 392, 262], 110, {
        type: "triangle",
        volume: 0.05,
      }),
  };
}
