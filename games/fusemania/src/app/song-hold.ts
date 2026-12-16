import { holdText } from "./presenter.js";
import type { SongLoadProgress } from "./song-load.js";

const KIB = 1024;
const MIB = KIB * KIB;
const bytes = (value: number): string =>
  value >= MIB
    ? `${(value / MIB).toFixed(1)} MB`
    : `${Math.round(value / KIB)} KB`;

function holdLabel(
  waiting: readonly string[],
  settled: boolean,
  progress?: SongLoadProgress,
) {
  return settled
    ? holdText(waiting, settled)
    : progress?.phase === "decoding"
      ? "PREPARING AUDIO…"
      : progress?.phase === "retrying"
        ? "RETRYING DOWNLOAD…"
        : holdText(waiting, settled);
}

function updateBar(
  bar: HTMLProgressElement,
  progress?: SongLoadProgress,
): string {
  const total = progress?.total;
  const known =
    progress?.phase === "downloading" && total !== undefined && total > 0;
  if (known) {
    const received = Math.min(progress.received, total);
    bar.value = received / total;
    bar.setAttribute(
      "aria-valuetext",
      `${Math.floor((received / total) * 100)} percent downloaded`,
    );
  } else {
    bar.removeAttribute("value");
    bar.removeAttribute("aria-valuetext");
  }
  return progress?.phase === "decoding"
    ? "Download complete · decoding audio"
    : progress?.phase === "retrying"
      ? "The download will retry shortly"
      : known
        ? `${Math.floor((progress.received / total) * 100)}% · ${bytes(progress.received)} / ${bytes(total)}`
        : progress?.received
          ? `${bytes(progress.received)} received`
          : "Waiting for song data";
}

/** Audio readiness over the live field; percentages only describe bytes actually received. */
export function createSongHold(document: Document) {
  const element = document.createElement("div");
  element.className = "fm-unlock fm-hold";
  const label = document.createElement("p");
  label.className = "fm-hold-label";
  label.setAttribute("role", "status");
  const bar = document.createElement("progress");
  bar.className = "fm-hold-progress";
  bar.max = 1;
  bar.setAttribute("aria-label", "Song download");
  const detail = document.createElement("p");
  detail.className = "fm-hold-detail";
  element.append(label, bar, detail);
  let before = "";
  let rendered = "";
  return {
    element,
    update(
      waiting: readonly string[],
      settled: boolean,
      progress?: SongLoadProgress,
    ) {
      const text = holdLabel(waiting, settled, progress);
      const state = `${text}|${progress?.phase}|${progress?.received}|${progress?.total}`;
      if (rendered === state) return;
      rendered = state;
      if (label.textContent !== text) label.textContent = text;
      bar.hidden = detail.hidden = settled;
      if (settled) return;
      const next = updateBar(bar, progress);
      if (next !== before) detail.textContent = before = next;
    },
  };
}
