import { NONE } from "../engine/index.js";

type Counts<K extends string> = Readonly<Partial<Record<K, number>>>;

/** `metal 800  crystal 800  eonium 400` */
export const counts = <K extends string>(
  ids: readonly K[],
  of: Counts<K>,
): string => ids.map((id) => `${id} ${of[id] ?? 0}`).join("  ");

/** The same, leaving out what there is none of; "none" when that is everything. */
export const held = <K extends string>(
  ids: readonly K[],
  of: Counts<K>,
): string =>
  ids
    .filter((id) => (of[id] ?? 0) > 0)
    .map((id) => `${id} ${of[id]}`)
    .join("  ") || "none";

/** `name=amount` pairs as the terminal's commands take them. */
export const pairs = <K extends string>(
  ids: readonly K[],
  of: Counts<K>,
): string =>
  ids
    .filter((id) => (of[id] ?? 0) > 0)
    .map((id) => `${id}=${of[id]}`)
    .join(" ");

export const planetName = (id: number): string =>
  id === NONE ? "none" : `planet ${id}`;

export const ticks = (count: number): string =>
  `${count} ${count === 1 ? "tick" : "ticks"}`;
