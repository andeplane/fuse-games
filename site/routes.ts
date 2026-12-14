/** Older Riders invites and solo bookmarks used the site root. Keep their query and fragment intact. */
export function legacyRidersLink(search: string): boolean {
  const query = new URLSearchParams(search);
  return ["room", "solo", "display"].some((key) => query.has(key));
}

/** Only the front door redirects old links. Party and individual games own their own room queries. */
export function homeRedirect(
  base: string,
  search: string,
  hash: string,
  homeEnabled: boolean,
): string | undefined {
  const query = new URLSearchParams(search);
  if (legacyRidersLink(search)) return `${base}fuseriders/${search}${hash}`;
  if (
    (!homeEnabled && !query.has("home")) ||
    ["open", "fold", "y2k"].some((key) => query.has(key))
  )
    return `${base}desktop/${search}${hash}`;
}
