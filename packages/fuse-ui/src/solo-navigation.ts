interface SoloWindow {
  location: { href: string; reload(): void };
  history: { pushState(state: null, unused: string, url: string): void };
  addEventListener(
    type: "popstate",
    listener: () => void,
    options: { once: true },
  ): void;
}

/**
 * Mount the game's ordinary solo route in the current document. The top bar
 * keeps its unlocked player, and the room can adopt the live menu scene.
 * Like Riders, rebuild on history traversal so a running game cannot keep
 * accepting input after the browser has left its route.
 */
export function enterSolo(
  win: SoloWindow,
  href: string,
  start: (params: URLSearchParams) => void,
): void {
  const current = new URL(win.location.href);
  const next = new URL(href, current);
  if (current.searchParams.has("mute") && !next.searchParams.has("mute"))
    next.searchParams.set("mute", "");
  win.history.pushState(null, "", next.href);
  win.addEventListener("popstate", () => win.location.reload(), { once: true });
  start(next.searchParams);
}
