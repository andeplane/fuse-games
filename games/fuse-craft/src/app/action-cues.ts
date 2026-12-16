import { type SoundCue } from "./audio.js";

const actionCues = new Map<string, SoundCue | null>([
  ["toggle-mute", null],
  ["close-panel", "back"],
  ["back-menu", "back"],
  ["close-help", "back"],
  ["cancel-placement", "back"],
  ["cancel-confirm", "back"],
  ["tutorial-close", "back"],
  ["leave-room", "back"],
  ["cancel-build", "cancel"],
  ["cancel-research", "cancel"],
  ["auto-expand", "toggle"],
  ["charge", "toggle"],
  ["fullscreen", "toggle"],
  ["help", "panel"],
  ["guide", "panel"],
  ["guide-section", "panel"],
  ["next-command-page", "panel"],
  ["report-metric", "panel"],
]);

/**
 * The interface sound for a clicked action. A command's result can also sound
 * from its match event. A null cue leaves sound to the handler.
 */
export function actionCue(action: string | undefined): SoundCue | null {
  if (!action) return "select";
  if (action.startsWith("build-")) return null;
  if (action.startsWith("particle-")) return "toggle";
  if (action.startsWith("mode-")) return "panel";
  const cue = actionCues.get(action);
  return cue === undefined ? "select" : cue;
}
