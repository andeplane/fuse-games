import type {
  AudioLike,
  GameAudio,
  GameAudioDependencies,
  GainLike,
  OscillatorLike,
  ParamLike,
  HumOptions,
  Hum,
} from "./game-audio.js";
interface Output {
  context(): AudioLike | undefined;
  output(): GainLike | undefined;
  hums: GainLike[];
}
function createHum(
  bus: Output,
  { type = "sawtooth", sub, cutoff = 520 }: HumOptions = {},
): Hum {
  const { output, hums } = bus;
  const glide = (param: ParamLike, value: number, seconds: number) => {
    const context = bus.context();
    if (!context) return;
    const at = context.currentTime;
    param.cancelScheduledValues(at);
    param.setValueAtTime(param.value, at);
    param.linearRampToValueAtTime(value, at + seconds);
  };
  let voice:
    | { main: OscillatorLike; under?: OscillatorLike; gain: GainLike }
    | undefined;
  return {
    set(frequency, volume) {
      const out = output();
      const context = bus.context();
      if (!context) return;
      if (!out) {
        // Muted, hidden or suspended: a voice must not keep its last volume for when sound returns.
        if (voice) {
          voice.gain.gain.cancelScheduledValues(context.currentTime);
          voice.gain.gain.setValueAtTime(0, context.currentTime);
        }
        return;
      }
      if (!voice) {
        if (volume <= 0) return;
        const main = context.createOscillator(),
          filter = context.createBiquadFilter(),
          gain = context.createGain(),
          at = context.currentTime;
        main.type = type;
        main.frequency.setValueAtTime(frequency, at);
        filter.type = "lowpass";
        filter.frequency.value = cutoff;
        gain.gain.setValueAtTime(0, at);
        main.connect(filter);
        filter.connect(gain);
        gain.connect(out);
        main.start(at);
        voice = { main, gain };
        if (sub) {
          const under = context.createOscillator();
          under.type = sub;
          under.frequency.setValueAtTime(frequency / 2, at);
          under.connect(filter);
          under.start(at);
          voice.under = under;
        }
        hums.push(gain);
      }
      glide(voice.main.frequency, frequency, 0.05);
      if (voice.under) glide(voice.under.frequency, frequency / 2, 0.05);
      glide(voice.gain.gain, Math.max(0, volume), 0.06);
    },
  };
}
export function gameEffects(
  deps: GameAudioDependencies,
  bus: Output,
): Pick<GameAudio, "tone" | "noise" | "hum"> {
  const { output } = bus;
  return {
    tone({
      frequency,
      duration,
      type = "sine",
      volume = 0.1,
      slide = 1,
      delay = 0,
    }) {
      const out = output();
      const context = bus.context();
      if (!context || !out) return;
      const osc = context.createOscillator(),
        gain = context.createGain(),
        at = context.currentTime + delay;
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, at);
      if (slide !== 1)
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(30, frequency * slide),
          at + duration,
        );
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(
        Math.max(0.0002, volume),
        at + 0.008,
      );
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      osc.connect(gain);
      gain.connect(out);
      osc.start(at);
      osc.stop(at + duration + 0.02);
    },
    noise({ duration, volume = 0.1, cutoff = 3000, delay = 0 }) {
      const out = output();
      const context = bus.context();
      if (!context || !out) return;
      const length = Math.max(1, Math.floor(context.sampleRate * duration)),
        buffer = context.createBuffer(1, length, context.sampleRate),
        data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++)
        data[i] = (deps.random() * 2 - 1) * (1 - i / length);
      const source = context.createBufferSource(),
        filter = context.createBiquadFilter(),
        gain = context.createGain();
      source.buffer = buffer;
      filter.type = "lowpass";
      filter.frequency.value = cutoff;
      gain.gain.value = volume;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      source.start(context.currentTime + delay);
    },
    hum: (options) => createHum(bus, options),
  };
}
