import { analyseRhythm } from "./analysis.js";
import type { Simfile } from "../engine/simfile.js";
import type { LabChart } from "./charts.js";
import { el, button, download } from "./lab-dom.js";
import { TAPPED, DETECTED, type Selection } from "./plot-layout.js";
import { FRAMES_PER_SECOND, type Spectra } from "./spectrum.js";
import type { RhythmResult } from "./rhythm.js";
import { scoreRhythm } from "./rhythm-score.js";
import { LEVELS, mapReferences, type Level } from "./rhythm-policy.js";
import {
  adjustedRhythm,
  policyDescription,
  songPolicies,
} from "./policy-preview.js";
const RHYTHM_READY = "Ready. Select a phrase or detect over the whole song.";

interface Editor {
  readonly songId: string;
  readonly muted: boolean;
  readonly sim: Simfile | undefined;
  readonly spectra: Spectra | undefined;
  readonly duration: number;
  readonly band: { lowHz: number; highHz: number } | undefined;
  readonly selection: Selection | undefined;
  readonly charts: readonly LabChart[];
  readonly tickSelect: HTMLSelectElement;
  audition(choice: string, span: { start: number; end: number }): void;
  cancelTicks(): void;
  draw(): void;
}
function rhythmControls(actions: {
  run(): void;
  listen(): void;
  exportEvents(): void;
  playReference(): void;
  clear(): void;
  compare(): void;
  applyPolicy(): void;
}) {
  const rhythmMode = el("select", { title: "Rhythm detection mode" });
  rhythmMode.append(
    el("option", { value: "melody", textContent: "Harmonic note attacks" }),
    el("option", { value: "attacks", textContent: "Band note attacks" }),
  );
  rhythmMode.value = "melody";
  const rhythmVoice = el("select", { title: "Rhythm layer / analysis band" });
  rhythmVoice.append(
    el("option", { value: "auto", textContent: "Auto · lead phrases / bass" }),
    el("option", { value: "lead", textContent: "Lead · 200–3000 Hz" }),
    el("option", { value: "bass", textContent: "Bass · 40–250 Hz" }),
    el("option", {
      value: "selected",
      textContent: "Selected / listening band",
    }),
  );
  rhythmMode.disabled = true;
  const rhythmSensitivity = el("input", {
    type: "range",
    min: "0",
    max: "1",
    step: "0.05",
    value: "0.6",
    title: "Higher sensitivity includes quieter attacks",
  });
  const sensitivityValue = el("output", { textContent: "60%" });
  const rhythmGap = el("select", {
    title:
      "Closest candidate spacing follows the song's local tempo, in quarter-note beats",
  });
  for (const subdivision of [8, 12, 16, 24, 32, 48])
    rhythmGap.append(
      el("option", {
        value: String(4 / subdivision),
        textContent: `${subdivision}${subdivision === 32 ? "nds" : "ths"}`,
      }),
    );
  rhythmGap.value = String(1 / 8);
  const detectButton = button(
    "Detect rhythm",
    () => actions.run(),
    "Analyse the selected phrase using the chosen musical layer and tempo-relative spacing",
  );
  const listenButton = button(
    "Listen",
    () => actions.listen(),
    "Play the analysed span with a click on each detected event",
  );
  const eventsButton = button(
    "Download events",
    () => {
      actions.exportEvents();
    },
    "Download unsnapped event times, pitch trace and novelty features (experimental, not training labels)",
  );
  const rhythmStatus = el("p", {
    className: "lab-dim",
    textContent: "Loading audio analysis…",
  });
  rhythmStatus.setAttribute("role", "status");
  const referenceSelect = el("select", {
    title: "Reference chart for timing comparison",
  });
  const policySelect = el("select", { title: "Difficulty policy" });
  policySelect.append(
    el("option", { value: "", textContent: "Raw detector" }),
    ...LEVELS.map((level) =>
      el("option", { value: level, textContent: level }),
    ),
  );
  const policyText = el("p", {
    className: "lab-dim",
    textContent: "Choose a difficulty to audition its Decisions policy.",
  });
  const comparisonText = el("p", {
    className: "lab-dim",
    textContent: "Detect rhythm to compare it with a chart.",
  });
  const referenceListen = button(
    "Listen to reference",
    () => {
      actions.playReference();
    },
    "Play the same span with clicks from the reference chart",
  );
  referenceListen.disabled = true;
  const rhythmBox = el(
    "section",
    { className: "lab-card lab-rhythm" },
    el("h2", { textContent: "Rhythm experiment" }),
    el("p", {
      className: "lab-dim",
      textContent:
        "Auto follows articulated lead phrases and uses bass elsewhere. Choose Lead, Bass, or your selected band to compare. Closest spacing follows the local tempo.",
    }),
    el("label", { className: "lab-rhythm-control" }, "Follow ", rhythmMode),
    el(
      "label",
      { className: "lab-rhythm-control" },
      "Sensitivity ",
      rhythmSensitivity,
      sensitivityValue,
    ),
    el("label", { className: "lab-rhythm-control" }, "Layer ", rhythmVoice),
    el(
      "label",
      { className: "lab-rhythm-control" },
      "Finest rhythm ",
      rhythmGap,
    ),
    el(
      "label",
      { className: "lab-rhythm-control" },
      "Difficulty ",
      policySelect,
    ),
    policyText,
    el(
      "div",
      { className: "lab-row" },
      detectButton,
      listenButton,
      button(
        "Clear",
        () => actions.clear(),
        "Remove only the experimental detections",
      ),
    ),
    rhythmStatus,
    eventsButton,
    el(
      "label",
      { className: "lab-rhythm-control" },
      "Reference ",
      referenceSelect,
    ),
    comparisonText,
    referenceListen,
    el("p", {
      className: "lab-dim",
      textContent:
        "White trace: estimated pitch. Orange dots: note attacks. Pitch changes are exported as features, separately from steps. Charts and your taps are unchanged.",
    }),
  );
  detectButton.disabled = listenButton.disabled = eventsButton.disabled = true;
  referenceSelect.onchange = () => actions.compare();
  policySelect.onchange = () => actions.applyPolicy();
  rhythmSensitivity.oninput = () => {
    sensitivityValue.textContent = `${Math.round(Number(rhythmSensitivity.value) * 100)}%`;
  };
  for (const control of [rhythmMode, rhythmVoice, rhythmSensitivity, rhythmGap])
    control.onchange = () => {
      rhythmMode.disabled = rhythmVoice.value === "auto";
      if (rhythmMode.disabled) rhythmMode.value = "melody";
      actions.clear();
      rhythmStatus.textContent =
        "Settings changed. Press Detect rhythm to analyse again.";
    };

  return {
    rhythmBox,
    rhythmVoice,
    rhythmMode,
    rhythmGap,
    rhythmSensitivity,
    comparisonText,
    policyText,
    policySelect,
    referenceSelect,
    referenceListen,
    rhythmStatus,
    detectButton,
    listenButton,
    eventsButton,
  };
}
function updateReferenceMenu(
  referenceSelect: HTMLSelectElement,
  charts: readonly LabChart[],
) {
  const previousReference = referenceSelect.value;
  const references = charts;
  const mapped = mapReferences(references.filter((c) => c.source === "song"));
  referenceSelect.replaceChildren(
    el("option", { value: "", textContent: "No reference at this level" }),
    ...references.map((c) =>
      el("option", {
        value: c.key,
        textContent:
          c.key === TAPPED
            ? "Your recorded taps"
            : `${mapped.find((r) => r.chart.key === c.key)?.level ?? c.label} · source ${c.label} ${c.chart.meter}`,
      }),
    ),
  );
  referenceSelect.value = references.some((c) => c.key === previousReference)
    ? previousReference
    : ([...references.filter((c) => c.key !== TAPPED)]
        .sort((a, b) => {
          // Match the game library and benchmark: authored Edit follows Challenge.
          const order = [
            "beginner",
            "easy",
            "medium",
            "hard",
            "challenge",
            "edit",
          ];
          const rank = (chart: LabChart) => {
            const i = order.indexOf(chart.chart.difficulty.toLowerCase());
            return i < 0 ? order.length : i;
          };
          return rank(a) - rank(b) || a.chart.meter - b.chart.meter;
        })
        .at(-1)?.key ?? "");
}
function selectPolicy(
  policySelect: HTMLSelectElement,
  policyText: HTMLElement,
  songId: string,
) {
  const policies = songPolicies(songId);
  const level = policySelect.value as Level;
  const policy = policies?.ladder[level];
  for (const option of policySelect.options)
    option.disabled = Boolean(option.value) && !policies;
  if (!policy && level) policySelect.value = "";
  policyText.textContent = policyDescription(level, policy, Boolean(policies));

  return { policy, level };
}
function detectionOptions(
  editor: Editor,
  controls: ReturnType<typeof rhythmControls>,
  sim: Simfile,
) {
  const { rhythmVoice, rhythmMode, rhythmGap, rhythmSensitivity } = controls;
  const { selection, band, duration } = editor;
  function rhythmBand() {
    switch (rhythmVoice.value) {
      case "lead":
        return { lowHz: 200, highHz: 3000 };
      case "bass":
        return { lowHz: 40, highHz: 250 };
      default:
        return selection?.lowHz !== undefined && selection.highHz !== undefined
          ? selection
          : band;
    }
  }
  const frequencies = rhythmBand();
  return {
    ...(rhythmVoice.value === "auto" ? { layer: "auto" as const } : {}),
    start: Math.max(0, selection?.start ?? 0),
    end: Math.min(duration, selection?.end ?? duration),
    lowHz: frequencies?.lowHz ?? 200,
    highHz: frequencies?.highHz ?? 3000,
    mode:
      rhythmMode.value === "attacks"
        ? ("attacks" as const)
        : ("melody" as const),
    sensitivity: Number(rhythmSensitivity.value),
    minGapBeats: Number(rhythmGap.value),
    timing: sim.timing,
  };
}
export class RhythmPanel {
  private readonly controls = rhythmControls({
    run: () => void this.detect(),
    listen: () => this.listen(),
    exportEvents: () => this.exportEvents(),
    playReference: () => this.playReference(),
    clear: () => this.clear(),
    compare: () => this.renderComparison(),
    applyPolicy: () => this.applyPolicy(),
  });
  private rawRhythm: RhythmResult | undefined;
  private rhythmRun: AbortController | undefined;
  private rhythm: RhythmResult | undefined;
  private readonly editor: Editor;
  constructor(editor: Editor) {
    this.editor = editor;
  }
  get element() {
    return this.controls.rhythmBox;
  }
  get result() {
    return this.rhythm;
  }
  updateBand(selected: boolean) {
    const { rhythmVoice, rhythmMode } = this.controls;
    if (selected) rhythmVoice.value = "selected";
    rhythmMode.disabled = rhythmVoice.value === "auto";
  }
  resetReference() {
    this.controls.referenceSelect.value = "";
  }
  loading() {
    this.clear();
    this.controls.detectButton.disabled = true;
    this.controls.rhythmStatus.textContent = "Loading audio analysis…";
  }
  ready() {
    this.controls.detectButton.disabled = false;
    this.controls.rhythmStatus.textContent = RHYTHM_READY;
  }
  failed() {
    this.controls.rhythmStatus.textContent =
      "Audio analysis unavailable. Select the song again to retry.";
  }
  updateReferences() {
    updateReferenceMenu(this.controls.referenceSelect, this.editor.charts);
    this.renderComparison();
    this.applyPolicy();
  }
  private exportEvents() {
    const { rhythm } = this;
    const { songId } = this.editor;
    const { policySelect } = this.controls;
    if (rhythm)
      download({
        name: `${songId}-detected-rhythm.json`,
        text: JSON.stringify(
          {
            version: 1,
            song: songId,
            experimental: true,
            policy: policySelect.value
              ? { level: policySelect.value, ...songPolicies(songId) }
              : undefined,
            frameSeconds: 1 / FRAMES_PER_SECOND,
            ...rhythm,
            pitch: Array.from(rhythm.pitch),
            novelty: Array.from(rhythm.novelty),
          },
          null,
          2,
        ),
        type: "application/json",
      });
  }
  private playReference() {
    const { rhythm } = this;
    const { referenceSelect } = this.controls;
    if (!rhythm || !referenceSelect.value) return;
    this.editor.audition(referenceSelect.value, rhythm.options);
  }
  private listen() {
    const { rhythm } = this;
    if (!rhythm?.events.length) return;
    this.editor.audition(DETECTED, rhythm.options);
  }
  comparison() {
    const { referenceSelect } = this.controls;
    const { charts } = this.editor;
    const { rhythm } = this;
    const reference = charts.find((c) => c.key === referenceSelect.value);
    if (!reference || !rhythm) return undefined;
    const { start, end } = rhythm.options;
    const score = scoreRhythm(
      reference.notes
        .filter((n) => n.kind !== "mine" && n.time >= start && n.time <= end)
        .map((n) => n.time),
      rhythm.events.map((e) => e.time),
      0.04,
    );
    return { chart: reference.label, ...score };
  }

  private renderComparison() {
    const { referenceListen, comparisonText } = this.controls;
    const { rhythm, rhythmRun } = this;
    const comparison = this.comparison();
    referenceListen.disabled = !comparison?.reference || Boolean(rhythmRun);
    comparisonText.textContent = comparison
      ? comparison.reference === 0
        ? `No reference steps in this span. Record taps or choose a chart to compare ${comparison.detected} detected events.`
        : `${comparison.matched}/${comparison.reference} reference rows matched · ${comparison.reference - comparison.matched} missed · ${comparison.detected - comparison.matched} extra clicks (±40 ms). F1 ${comparison.f1.toFixed(2)}. This measures chart agreement.`
      : rhythm
        ? "Choose an authored chart or your recorded taps above to compare."
        : "Detect rhythm to compare it with a chart.";
  }

  private finish() {
    const { policySelect, detectButton, listenButton, eventsButton } =
      this.controls;
    this.rhythmRun = undefined;
    policySelect.disabled = false;
    detectButton.disabled = !this.editor.spectra;
    listenButton.disabled = !this.rhythm?.events.length;
    eventsButton.disabled = !this.rhythm;
    this.renderComparison();
  }
  /** Run only on request. A later selection does not silently replace the result being auditioned. */

  private async detect() {
    const { sim, spectra } = this.editor;
    const {
      policySelect,
      detectButton,
      listenButton,
      eventsButton,
      referenceListen,
      rhythmStatus,
    } = this.controls;
    if (!spectra || !sim) return;
    this.rhythmRun?.abort();
    this.rhythmRun = new AbortController();
    const { signal } = this.rhythmRun;
    policySelect.disabled = true;
    detectButton.disabled = true;
    listenButton.disabled = eventsButton.disabled = true;
    referenceListen.disabled = true;
    rhythmStatus.textContent = "Detecting rhythm…";
    let reply: Awaited<ReturnType<typeof analyseRhythm>>;
    try {
      const options = detectionOptions(this.editor, this.controls, sim);
      reply = await analyseRhythm(spectra, options, signal);
      signal.throwIfAborted();
    } catch (error) {
      if (signal.aborted) return;
      this.finish();
      rhythmStatus.textContent =
        error instanceof Error
          ? error.message
          : "Detection failed. Try another span.";
      return;
    }
    this.finish();
    if (reply.kind === "error") {
      rhythmStatus.textContent = reply.message;
      return;
    }

    this.showResult(reply.result);
  }
  private showResult(result: RhythmResult) {
    const { cancelTicks, tickSelect, muted, draw } = this.editor;
    const { listenButton, eventsButton, rhythmStatus } = this.controls;
    cancelTicks();
    this.rawRhythm = result;
    this.rhythm = result;
    this.applyPolicy();
    const count = this.rhythm.events.length;
    listenButton.disabled = !count;
    eventsButton.disabled = false;
    const option = tickSelect.querySelector<HTMLOptionElement>(
      `option[value="${DETECTED}"]`,
    );
    if (option) option.disabled = !count;
    const o = result.options;
    rhythmStatus.textContent = `${count} events · ${o.start.toFixed(2)}–${o.end.toFixed(2)} s · ${Math.round(o.lowHz)}–${Math.round(o.highHz)} Hz. ${count ? "Listen, or choose Detected in the tick menu." : "Try a wider band or higher sensitivity."}${muted ? " This ?mute preview is silent; remove ?mute to hear it." : ""}`;
    this.renderComparison();
    draw();
  }

  private clear() {
    const {
      policySelect,
      detectButton,
      listenButton,
      eventsButton,
      rhythmStatus,
    } = this.controls;
    const { spectra, cancelTicks, tickSelect, draw } = this.editor;
    policySelect.disabled = false;
    this.rawRhythm = undefined;
    this.rhythmRun?.abort();
    this.rhythmRun = undefined;
    detectButton.disabled = !spectra;
    cancelTicks();
    this.rhythm = undefined;
    listenButton.disabled = eventsButton.disabled = true;
    const option = tickSelect.querySelector<HTMLOptionElement>(
      `option[value="${DETECTED}"]`,
    );
    if (option) option.disabled = true;
    if (tickSelect.value === DETECTED) tickSelect.value = "";
    rhythmStatus.textContent = RHYTHM_READY;
    this.renderComparison();
    draw();
  }

  private applyPolicy() {
    const { rawRhythm, rhythmRun } = this;
    const {
      policySelect,
      policyText,
      referenceSelect,
      listenButton,
      rhythmStatus,
    } = this.controls;
    const { charts, tickSelect, cancelTicks, songId, muted, draw } =
      this.editor;
    const { policy, level } = selectPolicy(policySelect, policyText, songId);
    const timing = charts[0]?.timing;
    if (!rawRhythm || !timing || rhythmRun) return;
    cancelTicks();
    const { start, end } = rawRhythm.options;
    const rhythm = (this.rhythm = adjustedRhythm(
      rawRhythm,
      timing,
      level,
      policy,
    ));
    if (policy && referenceSelect.value !== TAPPED)
      referenceSelect.value =
        mapReferences(charts.filter((c) => c.source === "song")).find(
          (r) => r.level === level,
        )?.chart.key ?? "";
    listenButton.disabled = !rhythm.events.length;
    const detected = tickSelect.querySelector<HTMLOptionElement>(
      `option[value="${DETECTED}"]`,
    );
    if (detected) detected.disabled = !rhythm.events.length;
    rhythmStatus.textContent = `${rhythm.events.length} ${policy ? level + " policy" : "raw"} events · ${start.toFixed(2)}–${end.toFixed(2)} s.${muted ? " Muted preview." : ""}`;
    this.renderComparison();
    draw();
  }
}
