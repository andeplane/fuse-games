import type { MountKind, MountView } from "../engine/view.js";
import { CLAWBEAK_STEPS, DRAKE_STEPS } from "../engine/view-kit.js";
import { mountFrame } from "./art/animate.js";
import { CLAWBEAK_DIPS, CLAWBEAK_FIGURE } from "./art/clawbeak.js";
import { DRAKE_DIPS, DRAKE_FIGURE } from "./art/drake.js";
import type { Figure } from "./pixel/kit.js";

/** What a beast kind draws with: its figure, whose frames `mountFrame` picks, and the rows each frame's saddle dips. */
interface MountArt {
  readonly figure: Figure;
  readonly dips: Readonly<Record<string, number>>;
}
/**
 * Every beast kind's art (a kind from a build with more of them draws as a clawbeak, as `mountFrame` plays it); an
 * ember drake's flame is drawn with it, at its depth (`drake-fx.ts`). It blinks as its blow winds up (a tail, an
 * inhale, a saddle thrust: every `TELEGRAPH` steps); the lash's ring is its own frame's. Its shadow is a third wider
 * than a body's, and its rider, sinking with the saddle as it dips (rising as a drake rears), casts none.
 */
export const MOUNT_ART: Readonly<Record<MountKind, MountArt>> = {
  clawbeak: { figure: CLAWBEAK_FIGURE, dips: CLAWBEAK_DIPS },
  drake: { figure: DRAKE_FIGURE, dips: DRAKE_DIPS },
};
export const TELEGRAPH = 3;
/** The steps each beast blow's anim winds up for, which it blinks through. */
const WINDUPS: Readonly<Partial<Record<string, number>>> = {
  sweep: CLAWBEAK_STEPS.windup,
  breathe: DRAKE_STEPS.inhale,
  lance: DRAKE_STEPS.lanceWindup,
};
export const winding = (mount: MountView) =>
  Object.hasOwn(WINDUPS, mount.anim) &&
  mount.animStep < WINDUPS[mount.anim]! &&
  Math.floor(mount.animStep / TELEGRAPH) % 2 === 0;
export const mountArt = (kind: MountKind) =>
  Object.hasOwn(MOUNT_ART, kind) ? MOUNT_ART[kind] : MOUNT_ART.clawbeak;
/** The beast rider `id` (of `kind`) sits, if it is in the view. */
export const mountUnder = (
  mounts: readonly MountView[],
  kind: "hero" | "enemy",
  id: number,
) => mounts.find((each) => each.rider?.kind === kind && each.rider.id === id);
/**
 * The rows the saddle of `mount` dips in its frame, or undefined for a rider whose beast is not in the view: it keeps
 * its own height and shadow, rather than hanging in the air shadowless.
 */
export function saddleDip(mount: MountView | undefined): number | undefined {
  if (!mount) return undefined;
  const frame = mountFrame(mount.kind, mount.anim, mount.animStep);
  return mountArt(mount.kind).dips[frame] ?? 0;
}
