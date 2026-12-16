/** Turns `from` toward `to` by at most `step` radians, the short way round. */
export function approachAngle(from: number, to: number, step: number): number {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return Math.abs(delta) <= step ? to : from + Math.sign(delta) * step;
}

/** How high a body bobs this frame: a walking hop while it moves, a slow breath while it stands. */
export function bob(
  moving: boolean,
  now: number,
  id: number,
  tracked: boolean,
): number {
  if (tracked) return moving ? Math.abs(Math.sin(now / 45 + id)) * 0.008 : 0;
  return moving
    ? Math.abs(Math.sin(now / 95 + id)) * 0.045
    : (Math.sin(now / 700 + id) + 1) * 0.006;
}

/** A leg's swing in radians (forward positive) this frame: in step with `bob`'s hop, the two sides opposite. */
export function legSwing(
  moving: boolean,
  now: number,
  id: number,
  side: number,
): number {
  return moving ? Math.sin(now / 95 + id) * 0.6 * side : 0;
}

/** How far back (tiles) a gun has kicked `ms` after it fired: a sharp kick that eases home within 220 ms. */
export function recoil(ms: number): number {
  return ms >= 0 && ms < 220 ? 0.07 * (1 - ms / 220) ** 2 : 0;
}

/** Where a tank's track links stand: its position along its heading, so they roll exactly as far as it drives. */
export function treadPhase(x: number, z: number, yaw: number): number {
  const d = (x * Math.sin(yaw) + z * Math.cos(yaw)) * 16;
  return d - Math.floor(d);
}

/** Bends a flag cloth's vertices (built along +x from the pole) into a travelling wave; the pole edge stays put. */
export function waveCloth(
  base: ArrayLike<number>,
  out: { setZ(i: number, z: number): unknown },
  now: number,
): void {
  for (let i = 0; i < base.length / 3; i++) {
    const x = base[i * 3]!;
    out.setZ(
      i,
      Math.sin(x * 9 - now / 160) * 0.09 * x + Math.sin(now / 500) * 0.04 * x,
    );
  }
}
