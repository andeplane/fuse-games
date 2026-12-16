import { LAB_RATE, type Spectra } from "./spectrum.js";
import type { SpectrumReply, SpectrumRequest } from "./spectrum-worker.js";
import { analyseInWorker } from "./analysis-worker.js";
import type { RhythmRequest, RhythmReply } from "./rhythm-worker.js";

export function monoSamples(low: AudioBuffer) {
  const mono = new Float32Array(low.length);
  for (let channel = 0; channel < low.numberOfChannels; channel++) {
    const data = low.getChannelData(channel);
    for (let i = 0; i < mono.length; i++)
      mono[i]! += data[i]! / low.numberOfChannels;
  }
  return mono;
}

export function analyseSpectrum(
  mono: ReturnType<typeof monoSamples>,
  signal: AbortSignal,
  say: (message: string) => void,
) {
  return analyseInWorker<SpectrumReply, Spectra>({
    create: () =>
      new Worker(new URL("./spectrum-worker.ts", import.meta.url), {
        type: "module",
      }),
    signal,
    request: { samples: mono, rate: LAB_RATE } satisfies SpectrumRequest,
    transfer: [mono.buffer],
    read(reply) {
      if (reply.kind === "done") return reply;
      say(`analysing audio… ${Math.round(reply.share * 100)}%`);
    },
    failure: (event) => event.message || "the analysis worker failed",
  });
}

export function analyseRhythm(
  spectra: Spectra,
  options: RhythmRequest["options"],
  signal: AbortSignal,
) {
  const detail = spectra.detail.slice();
  return analyseInWorker<RhythmReply, RhythmReply>({
    create: () =>
      new Worker(new URL("./rhythm-worker.ts", import.meta.url), {
        type: "module",
      }),
    signal,
    request: {
      spectra: {
        frames: spectra.frames,
        detailBins: spectra.detailBins,
        detail,
      },
      options,
    } satisfies RhythmRequest,
    transfer: [detail.buffer],
    read: (result) => result,
    failure: () => "Detection failed. Press Detect rhythm to retry.",
  });
}
