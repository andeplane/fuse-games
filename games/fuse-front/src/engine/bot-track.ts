import type { Lane } from "./map.js";
import { div, isqrt } from "./math.js";
import { centreOf, tileOf } from "./move.js";
import { waypoints } from "./waves.js";
import { d2 } from "./bot-aim.js";

/** A lane's waypoint centres in one team's order, with the length walked to each (sub-pixels). */
type Track = { xs: number[]; ys: number[]; at: number[] };
const tracks = new WeakMap<Lane, Track[]>();
export function trackOf(lane: Lane, team: number): Track {
  let pair = tracks.get(lane);
  if (pair === undefined)
    tracks.set(
      lane,
      (pair = [0, 1].map((side) => {
        const path = waypoints(lane, side);
        const [xs, ys] = [
          path.map((p) => centreOf(p.x)),
          path.map((p) => centreOf(p.y)),
        ];
        const at = [0];
        for (let i = 1; i < xs.length; i++)
          at.push(
            at[i - 1]! + isqrt(d2(xs[i]!, ys[i]!, xs[i - 1]!, ys[i - 1]!)),
          );
        return { xs, ys, at };
      })),
    );
  return pair[team]!;
}

/** The point `t` along leg `i` (ending at waypoint i) of `track`. */
const onLeg = (track: Track, i: number, t: number): [number, number] => {
  const length = track.at[i]! - track.at[i - 1]!;
  const [ax, ay] = [track.xs[i - 1]!, track.ys[i - 1]!];
  if (length === 0) return [ax, ay];
  return [
    ax + div((track.xs[i]! - ax) * t, length),
    ay + div((track.ys[i]! - ay) * t, length),
  ];
};

/** How far along `track` the point of it nearest (x, y) lies. */
export function progress(track: Track, x: number, y: number): number {
  let best = 0,
    bestD = -1;
  for (let i = 1; i < track.xs.length; i++) {
    const length = track.at[i]! - track.at[i - 1]!;
    const [ax, ay] = [track.xs[i - 1]!, track.ys[i - 1]!];
    const dot = (x - ax) * (track.xs[i]! - ax) + (y - ay) * (track.ys[i]! - ay);
    const along = length === 0 ? 0 : div(dot, length);
    const t = along < 0 ? 0 : along > length ? length : along;
    const d = d2(x, y, ...onLeg(track, i, t));
    if (bestD < 0 || d < bestD) [best, bestD] = [track.at[i - 1]! + t, d];
  }
  return best;
}

/** The tile `distance` along `track`, clamped to its ends: on a straight leg, so walkable. */
export function tileAt(track: Track, distance: number): [number, number] {
  const end = track.at.at(-1)!;
  const d = distance < 0 ? 0 : distance > end ? end : distance;
  let i = 1;
  while (i < track.at.length - 1 && track.at[i]! < d) i++;
  const [x, y] = onLeg(track, i, d - track.at[i - 1]!);
  return [tileOf(x), tileOf(y)];
}
