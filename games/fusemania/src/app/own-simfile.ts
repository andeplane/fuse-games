import { button, el } from "fuse-ui";
import {
  MAX_SIMFILE_BYTES,
  createLibrary,
  type Library,
} from "../engine/index.js";
import { SONGS_DATA } from "../songs.js";
import { CUSTOM } from "./song-catalog.js";

export function ownSimfile(launch: (library: Library) => void) {
  // A player's own simfile: any 4-panel .sm, .ssc or .dwi with its music, for a solo run on this device.
  const own = el("details", "", "fm-own"),
    ownChart = el("input"),
    ownAudio = el("input"),
    ownPlay = button("PLAY THIS SIMFILE", "fm-own-play"),
    ownError = el("p", "", "fm-own-error");
  ownChart.type = ownAudio.type = "file";
  ownChart.accept = ".sm,.ssc,.dwi,text/plain";
  ownAudio.accept = "audio/*,.ogg,.mp3,.m4a,.wav";
  ownError.setAttribute("role", "alert");
  const field = (label: string, input: HTMLInputElement) => {
    const row = el("label", "", "fm-own-field");
    row.append(el("span", label), input);
    return row;
  };
  own.append(
    el("summary", "PLAY YOUR OWN STEPMANIA FILE"),
    el(
      "p",
      "Pick a simfile (.sm, .ssc or .dwi) and its music. They stay on this device.",
    ),
    field("Simfile", ownChart),
    field("Music", ownAudio),
    ownPlay,
    ownError,
  );
  ownPlay.onclick = async () => {
    const chart = ownChart.files?.[0],
      music = ownAudio.files?.[0];
    if (!chart || !music) {
      ownError.textContent = "Pick both the simfile and its music file.";
      return;
    }
    if (chart.size > MAX_SIMFILE_BYTES) {
      ownError.textContent = "That simfile is too large.";
      return;
    }
    // One start however often the button is pressed while the file is read.
    ownPlay.disabled = true;
    const ssc = await chart.text().catch(() => "");
    if (!createLibrary([{ id: CUSTOM, audio: "", ssc }]).song(CUSTOM)) {
      ownPlay.disabled = false;
      ownError.textContent =
        "No 4-panel (dance-single) chart could be read from that file.";
      return;
    }
    const source = { id: CUSTOM, audio: URL.createObjectURL(music), ssc };
    launch(createLibrary([...SONGS_DATA, source]));
  };
  return own;
}
