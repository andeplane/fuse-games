/** The simulation stores one world pixel as 256 fixed-point units. */
export const SUBPIXELS = 256;

/** Preserve the source's truncation toward zero, including negative steps. */
export const wholeSubpixels = (value: number) => Math.trunc(value) / SUBPIXELS;
