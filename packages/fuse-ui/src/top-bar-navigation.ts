import { button, el } from "./dom.js";
import { escapeIsTaken } from "./back.js";
import type { BarLayout } from "./top-bar-layout.js";
/** The keys that press a focused button. */
const PRESSES = new Set([" ", "Enter"]);

function floatingMenu({ root, doc, toggle, menu }: BarLayout) {
  const shown = (node: HTMLElement) =>
    node.isConnected &&
    !node.closest("[hidden]") &&
    node.checkVisibility?.({ visibilityProperty: true }) !== false;
  /**
   * The menu button a match keeps on the screen when it hides this bar: a game menu (Bombers' MENU), or with `menus`
   * any on-screen menu button (`data-fui-menu-button`, the phone layout's ☰ MENU).
   */
  const gameTrigger = (menus = false) =>
    [
      ...doc.querySelectorAll<HTMLElement>(
        menus
          ? ".fui-game-menu-trigger, [data-fui-menu-button]"
          : ".fui-game-menu-trigger",
      ),
    ].find((trigger) => !menu.dialog.contains(trigger) && shown(trigger));
  // A ☰ is always on the screen, top right. A match that hides this bar for room (a phone held sideways, a full-screen
  // arena) gets this floating one instead, which opens the same menu: Back to lobby and Main menu are never out of reach.
  const float = el("div", "", "fui-top-bar-float", doc);
  const floatToggle = button("", "fui-top-bar-toggle", doc);
  floatToggle.setAttribute("aria-label", "Open game menu");
  floatToggle.setAttribute("aria-haspopup", "dialog");
  floatToggle.innerHTML = toggle.innerHTML;
  float.append(floatToggle);
  float.hidden = true;
  // Keys pressed in the menu while it is lent to the floating ☰ stay in the menu, as they do in the bar.
  float.addEventListener("keydown", (event) => event.stopPropagation());
  floatToggle.onclick = () => {
    float.append(menu.dialog);
    toggle.click();
  };
  const placeFloat = () => {
    if (menu.dialog.open) return;
    if (menu.dialog.parentElement !== root) root.append(menu.dialog);
    const wanted =
      root.isConnected &&
      !doc.body?.classList.contains("at-entrance") &&
      !shown(toggle) &&
      !gameTrigger(true) &&
      // A page can hold a second bar (Hook Havok's), whose ☰ or floating ☰ already answers.
      ![...doc.querySelectorAll<HTMLElement>(".fui-top-bar-toggle")].some(
        (other) => other !== toggle && other !== floatToggle && shown(other),
      );
    if (wanted && float.parentElement !== doc.body) doc.body?.append(float);
    if (float.hidden === wanted) float.hidden = !wanted;
  };
  // Whether the bar is shown is each game's CSS (a phone turned sideways, a match starting): the ☰ in the bar changes
  // size when it goes (to nothing) or comes back, and that is when the floating one is placed.
  const view = doc.defaultView;
  const Resize = view?.ResizeObserver;
  // A game's own on-screen menu can arrive a moment after the bar goes, so the place is looked at again then.
  const settle = () => {
    placeFloat();
    for (const wait of [250, 1000]) view?.setTimeout(placeFloat, wait);
  };
  if (Resize) new Resize(settle).observe(toggle);
  view?.addEventListener("resize", placeFloat);
  return { gameTrigger, shown, placeFloat, float, floatToggle };
}
function openIfUnused(
  { menu, doc, root, toggle }: BarLayout,
  {
    gameTrigger,
    shown,
    placeFloat,
    float,
    floatToggle,
  }: ReturnType<typeof floatingMenu>,
  event: KeyboardEvent,
) {
  if (event.defaultPrevented || menu.dialog.open) return;
  if (!root.isConnected || doc.querySelector("dialog[open]")) return;
  if (shown(toggle)) return toggle.click();
  // A match that hides the bar keeps the game menu on the screen instead (Bombers' MENU): Escape opens that.
  const trigger = gameTrigger();
  if (trigger) return trigger.click();
  placeFloat();
  if (!float.hidden) floatToggle.click();
  else gameTrigger(true)?.click();
}
export function installNavigation(bar: BarLayout) {
  const { context, root, menu, doc } = bar;
  // Header controls keep native keyboard activation while the match continues
  // behind them. Keyup still reaches the game so previously held keys release.
  // The context is the game's own content, lent to the bar (a roster, the host's actions): a key pressed with
  // focus left there after a click is still the game's, or Space would press that button again instead of the bomb.
  // So is a game menu the game keeps in the bar itself rather than in the dialog: Escape closes it and the arrows
  // walk it from the document, where it listens. Space and Enter press the focused button and stay here, or they
  // would fire in the match as well.
  root.addEventListener("keydown", (event) => {
    const target = event.target as Element | null;
    const games =
      context.contains(target) ||
      (!PRESSES.has(event.key) &&
        !menu.dialog.contains(target) &&
        !!target?.closest?.(".fui-game-menu"));
    if (!games) event.stopPropagation();
  });
  const floating = floatingMenu(bar);
  const { float, floatToggle } = floating;
  // Escape nobody else used opens this menu, as a pause key does: in a match that is where Back to lobby and
  // Main menu are. Escape that closes a dialog, the game menu or the portal, or that a page uses as Back, is theirs.
  // The page's own listeners may come after this one, so the answer waits for the press to finish.
  doc.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || event.repeat) return;
      if (escapeIsTaken(event, doc)) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest?.(
          "input, textarea, select, [contenteditable], .fui-game-menu",
        )
      )
        return;
      doc.defaultView?.setTimeout(() => openIfUnused(bar, floating, event), 0);
    },
    true,
  );
  return { float, floatToggle };
}
export function installClosing(
  { menu, root, doc, toggle }: BarLayout,
  { float, floatToggle }: ReturnType<typeof installNavigation>,
  {
    gameMenu,
    renderSound,
    closed,
  }: { gameMenu: () => void; renderSound: () => void; closed: () => void },
) {
  // A game's own menu lives in this dialog as "Game controls". Its closing actions close the dialog before they run,
  // and a dialog closed any other way (Escape, Close) collapses that menu: otherwise the game stays paused for input
  // behind a menu nobody can see, and focus cannot return to the arena while the modal holds the page inert.
  menu.body.addEventListener(
    "click",
    (event) => {
      const target = event.target as Element | null;
      if (target?.closest?.("[data-fui-menu-dismiss]") && menu.dialog.open)
        menu.dialog.close();
    },
    true,
  );
  menu.dialog.addEventListener("close", () => {
    if (menu.dialog.parentElement !== root) root.append(menu.dialog);
    gameMenu();
    renderSound();
    toggle.setAttribute("aria-expanded", "false");
    for (const trigger of menu.body.querySelectorAll<HTMLElement>(
      '.fui-game-menu-trigger[aria-expanded="true"]',
    ))
      trigger.click();
    // Native close normally restores the opener. Preserve focus moved by a game action or another
    // dialog, and let a running game choose its keyboard input surface after the fallback.
    const active = doc.activeElement;
    if (!active || active === doc.body || menu.dialog.contains(active))
      (float.hidden ? toggle : floatToggle).focus();
    closed();
  });
}
