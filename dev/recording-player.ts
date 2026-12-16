import type { RecordingDetail, SegmentView } from "fuse-telemetry/contracts";
import type { Dom } from "./dom.js";
import type { PrivateMedia } from "./sessions.js";
import { timestamp } from "./model.js";

function createPlayer(
  node: Dom["node"],
  section: HTMLElement,
  media: PrivateMedia,
) {
  const playerArea = node("div", "player-area");
  const audio = node("audio");
  audio.controls = true;
  audio.preload = "metadata";
  audio.setAttribute("aria-label", "Private playtest audio");
  const playerStatus = node(
    "p",
    "muted",
    "Choose a transcript timestamp or report to load its audio chunk.",
  );
  playerStatus.setAttribute("role", "status");
  playerArea.append(audio, playerStatus);
  section.append(playerArea);
  media.onDispose(() => {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  });
  return { audio, playerStatus };
}

function configureAudio(
  { audio, playerStatus }: ReturnType<typeof createPlayer>,
  chunk: SegmentView,
  offset: number,
  selected: () => boolean,
) {
  audio.onloadedmetadata = () => {
    if (!selected()) return;
    audio.currentTime = Math.max(0, (offset - chunk.startMs) / 1000);
    void audio.play().catch(() => {
      if (selected())
        playerStatus.textContent = "Audio is ready. Press play to listen.";
    });
  };
  audio.onerror = () => {
    if (selected())
      playerStatus.textContent =
        "This audio chunk could not be played. Choose another timestamp or refresh.";
  };
  playerStatus.textContent = `Audio chunk ${timestamp(chunk.startMs)}–${timestamp(chunk.endMs)}. Player time is relative to this chunk.`;
}
export function recordingPlayer(
  node: Dom["node"],
  section: HTMLElement,
  detail: RecordingDetail,
  media: PrivateMedia,
) {
  const player = createPlayer(node, section, media);
  const { audio, playerStatus } = player;
  let playRequest = 0;
  let activeAudio: string | undefined;
  const seek = (offset: number) => {
    const current = ++playRequest;
    const chunk = detail.segments.find(
      (item) => offset >= item.startMs && offset < item.endMs,
    );
    if (!chunk?.audioUrl) {
      playerStatus.textContent =
        "Audio is unavailable at this timestamp. It may not have uploaded or may have expired.";
      return;
    }
    const audioUrl = chunk.audioUrl;
    const selected = () => media.active() && current === playRequest;
    playerStatus.textContent = `Loading audio at ${timestamp(offset)}…`;
    const load = async () => {
      if (!selected()) return;
      try {
        const url = await media.blob(audioUrl);
        if (!selected()) {
          media.release(url);
          return;
        }
        audio.pause();
        if (activeAudio) media.release(activeAudio);
        activeAudio = url;
        audio.src = url;
        configureAudio(player, chunk, offset, selected);
      } catch (error) {
        if (selected())
          media.error(
            error,
            playerStatus,
            () => {
              void load();
            },
            selected,
          );
      }
    };
    void load();
  };
  return seek;
}
