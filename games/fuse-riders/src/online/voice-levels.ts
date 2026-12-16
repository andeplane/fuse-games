export interface VoiceMeter {
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  samples: Uint8Array<ArrayBuffer>;
}

/** One shared Web Audio context for the local and remote speaking indicators. */
export class VoiceLevels {
  private context?: AudioContext;
  resume() {
    try {
      this.context ??= new AudioContext();
      void this.context.resume().catch(() => {});
    } catch {
      /* Audio elements still work without speaking meters. */
    }
  }
  close() {
    if (this.context) void this.context.close().catch(() => {});
  }
  connect(track: MediaStreamTrack): VoiceMeter | undefined {
    if (!this.context) return;
    try {
      const source = this.context.createMediaStreamSource(
          new MediaStream([track]),
        ),
        analyser = this.context.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      return { source, analyser, samples: new Uint8Array(256) };
    } catch {
      return;
    }
  }
  disconnect(meter?: VoiceMeter): void {
    meter?.source.disconnect();
    meter?.analyser.disconnect();
  }
  active(meter?: VoiceMeter): boolean {
    if (!meter || this.context?.state !== "running") return false;
    meter.analyser.getByteTimeDomainData(meter.samples);
    let sum = 0;
    for (const value of meter.samples) sum += ((value - 128) / 128) ** 2;
    return Math.sqrt(sum / meter.samples.length) > 0.025;
  }
}
