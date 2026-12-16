import { el } from "fuse-ui";

/** Canvases that animate while shown: the splash's depot, the rules panels and the lobby's bays. */
export const animations = new Set<(now: number) => void>();
const animate = (now: number) => {
  for (const run of animations) run(now);
  requestAnimationFrame(animate);
};
requestAnimationFrame(animate);

export function pictureCanvas(
  width: number,
  height: number,
  className: string,
) {
  const canvas = el("canvas", "", className) as HTMLCanvasElement;
  const ratio = Math.min(2, window.devicePixelRatio || 1) * 1.5;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const g = canvas.getContext("2d")!;
  return { canvas, g, ratio };
}
