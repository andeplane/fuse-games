import {
  bandFlux,
  detailBinAt,
  detailHz,
  LAB_RATE,
  MEL_BANDS,
  melBandAt,
  melBandHz,
  quantile,
  type Spectra,
} from "./spectrum.js";

import { analyseSpectrum, monoSamples } from "./analysis.js";
import type { Plot, Layout, Selection } from "./plot-layout.js";
import { drawPlot } from "./plot.js";
import { spectrumTiles } from "./plot-spectrum.js";

interface AnalysisHost {
  ensureContext(): AudioContext;
  preparePlayback(buffer: AudioBuffer): void;
  say(message: string): void;
  draw(): void;
  ready(): void;
  complete(frames: number): void;
}

const intensityScale = (values: Float32Array) =>
  Math.max(1e-6, quantile(values, 0.995));
export class SpectrumView {
  spectra: Spectra | undefined;
  flux: Float32Array | undefined;
  tiles: ReturnType<typeof spectrumTiles> = [];
  private onsetScale = 1;
  private fluxScale = 1;
  private readonly isModel: () => boolean;
  private readonly floor: () => number;
  constructor(isModel: () => boolean, floor: () => number) {
    this.isModel = isModel;
    this.floor = floor;
  }
  async analyse(audioUrl: string, signal: AbortSignal, host: AnalysisHost) {
    const { ensureContext, preparePlayback, draw, say } = host;
    const bytes = await (await fetch(audioUrl, { signal })).arrayBuffer();
    signal.throwIfAborted();
    const context = ensureContext();
    const decoded = await context.decodeAudioData(bytes.slice(0));
    signal.throwIfAborted();
    preparePlayback(decoded);
    const offline = new OfflineAudioContext(1, 1, LAB_RATE);
    const low = await offline.decodeAudioData(bytes);
    signal.throwIfAborted();
    const mono = monoSamples(low);
    say("analysing audio…");
    draw();
    const result = await analyseSpectrum(mono, signal, say);
    signal.throwIfAborted();

    this.spectra = result;
    host.ready();
    this.onsetScale = intensityScale(result.onset);
    this.buildTiles();
    host.complete(result.frames);
  }
  buildTiles() {
    if (this.spectra)
      this.tiles = spectrumTiles(this.spectra, this.isModel(), this.floor());
  }
  updateFlux(selection: Selection | undefined) {
    const { spectra } = this;
    if (
      !spectra ||
      selection?.lowHz === undefined ||
      selection.highHz === undefined
    ) {
      this.flux = undefined;
      return;
    }
    this.flux = bandFlux(spectra, selection.lowHz, selection.highHz);

    this.fluxScale = intensityScale(this.flux);
  }
  xOfHz(layout: Layout, hz: number): number {
    const { specX, specW } = layout;
    if (this.isModel())
      return specX + ((melBandAt(hz) + 0.5) / MEL_BANDS) * specW;
    const bins = this.spectra?.detailBins ?? 1;
    return specX + ((detailBinAt(hz) + 0.5) / bins) * specW;
  }
  hzOfX(layout: Layout, x: number): number {
    const { specX, specW } = layout;
    const share = (x - specX) / specW;
    if (this.isModel()) return melBandHz(share * MEL_BANDS - 0.5);
    const bins = this.spectra?.detailBins ?? 1;
    return detailHz(share * bins - 0.5);
  }

  draw(
    view: Omit<
      Plot,
      "model" | "spectra" | "onsetScale" | "tiles" | "flux" | "fluxScale"
    >,
  ) {
    const { spectra, onsetScale, tiles, flux, fluxScale } = this;
    drawPlot({
      ...view,
      model: this.isModel(),
      spectra,
      onsetScale,
      tiles,
      flux,
      fluxScale,
    });
  }
}
