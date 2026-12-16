export const INTENT = "fuse-playtest-recording-intent";
export const DENIED = "fuse-playtest-access-denied";
export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function recordingRequested(
  search: string,
  stored: string | null,
): boolean {
  const query = new URLSearchParams(search);
  return query.has("record") || query.has("report") || stored === "1";
}
export function recordingTime(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
export function failure(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed. Try again.";
}
export interface RecordingContext {
  recordingId: string;
  offsetMs: number;
}
export function mountOverlays(doc: Document) {
  const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const result = doc.createElement(tag);
    result.textContent = text;
    return result;
  };
  const button = (text: string, action: (event: MouseEvent) => void) => {
    const result = node("button", text);
    result.type = "button";
    result.className = "fui-button";
    result.onclick = action;
    return result;
  };
  // Game roots are often replaced during navigation. Keep these overlays alive
  // under the body while opting in to the shared dialog/button styling.
  const overlays = node("div");
  overlays.className = "fui-app";
  overlays.dataset.fuiPlaytest = "overlays";
  overlays.style.display = "contents";
  doc.body.append(overlays);
  return { doc, node, button, overlays };
}
export type PlaytestPage = ReturnType<typeof mountOverlays>;
