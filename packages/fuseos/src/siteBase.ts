/** Games and shared assets are siblings of /desktop/, including on a relative static build. */
const base = import.meta.env?.BASE_URL ?? "/";
export const siteBase = base === "./" || base === "" ? "../" : base;
