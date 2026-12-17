import { button, el } from "./dom.js";
import { createDialog } from "./dialog.js";
import { menuKeys } from "./menu-keys.js";
import { createPhoneGameHome } from "./embedded.js";
import type { TopBarOptions } from "./top-bar.js";
import type { createRadio } from "./radio.js";
const bindings = new WeakMap<HTMLElement, () => void>();
export function barLayout(
  root: HTMLElement,
  doc: Document,
  radio: ReturnType<typeof createRadio> | undefined,
) {
  const left = el("div", "", "fui-top-bar-left", doc);
  const right = el("div", "", "fui-top-bar-right", doc);
  const context = el("div", "", "fui-top-bar-context", doc);
  const account = button("Sign in", "fui-top-bar-account", doc);
  account.hidden = true;
  const sound = button("Sound on", "fui-top-bar-sound", doc);
  sound.hidden = true;
  const toggle = button("", "fui-top-bar-toggle", doc);
  toggle.setAttribute("aria-label", "Open game menu");
  toggle.setAttribute("aria-haspopup", "dialog");
  toggle.setAttribute("aria-expanded", "false");
  toggle.innerHTML =
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const menu = createDialog({ title: "Game menu", document: doc });
  menu.dialog.classList.add("fui-top-bar-menu");
  menu.body.classList.add("fui-top-bar-actions");
  // Heard on the dialog: the bar keeps its keys from the page, and a modal holds the focus in here anyway.
  menuKeys(menu.dialog, {
    scope: menu.dialog,
    document: doc,
    items: () =>
      [
        ...menu.dialog.querySelectorAll<HTMLElement>(
          "button, a[href], input, select",
        ),
      ].filter(
        (item) =>
          item.checkVisibility?.({ visibilityProperty: true }) !== false,
      ),
  });
  const radioEntry = button("Radio", "fui-top-bar-radio", doc);
  const optionsEntry = button(
    "Player options",
    "fui-top-bar-player-options",
    doc,
  );
  const detailClass = "fui-dialog-body fui-top-bar-actions fui-top-bar-detail";
  const channel = el("div", "", detailClass, doc);
  const preferences = el("div", "", detailClass, doc);
  const master = button("", "fui-player-sound", doc);
  const custom = el("div", "", "fui-player-custom", doc);
  preferences.append(master, custom);
  if (radio) {
    channel.append(radio.element);
    preferences.insertBefore(radio.volumeControl, custom);
  }
  channel.hidden = preferences.hidden = true;
  menu.body.append(radioEntry, optionsEntry);
  const home = createPhoneGameHome(doc);
  if (home) menu.body.prepend(home);
  menu.dialog.append(channel, preferences);
  const owned = new Set<Node>([left, right, context, menu.dialog]);
  return {
    root,
    doc,
    left,
    right,
    context,
    account,
    sound,
    toggle,
    menu,
    radioEntry,
    optionsEntry,
    channel,
    preferences,
    master,
    custom,
    owned,
  };
}
export type BarLayout = ReturnType<typeof barLayout>;
function positionBrand({ root, left }: BarLayout, next: TopBarOptions) {
  const portal = root.querySelector<HTMLElement>(".fui-portal");
  const brand =
    next.brand ??
    root.querySelector<HTMLElement>(
      '[class*="brand"], .landing-logo, .wordmark',
    ) ??
    ([...root.children].find((node) => node.tagName === "A") as
      HTMLElement | undefined);
  const profile =
    next.account ??
    root.querySelector<HTMLButtonElement>(".fui-social > button");
  if (portal && portal.parentElement !== left) left.prepend(portal);
  if (brand && brand !== left && brand.parentElement !== left) {
    brand.classList.add("fui-top-bar-brand");
    left.append(brand);
  }
  return profile;
}
export function bindBarAccount(bar: BarLayout) {
  const { doc, account } = bar;
  let source: HTMLElement | undefined;
  let releaseAccount: (() => void) | undefined;
  function refresh(next: TopBarOptions) {
    const profile = positionBrand(bar, next);
    if (
      profile &&
      (profile !== source || bindings.get(profile) !== releaseAccount)
    ) {
      source = profile;
      profile.classList.add("fui-top-bar-account-source");
      bindings.get(profile)?.();
      const sync = () => {
        const text = profile.textContent?.trim() || "Sign in";
        if (account.textContent !== text) account.textContent = text;
        account.title = text.replace(/\s+/g, " ");
        account.disabled = profile.hasAttribute("disabled");
        account.hidden = false;
      };
      sync();
      const Observer = doc.defaultView?.MutationObserver;
      const observer = Observer ? new Observer(sync) : undefined;
      observer?.observe(profile, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled"],
      });
      releaseAccount = () => observer?.disconnect();
      bindings.set(profile, releaseAccount);
    }
  }
  return { refresh, open: () => source?.click() };
}
export function moveBarContent({
  root,
  owned,
  preferences,
  custom,
  context,
  menu,
}: BarLayout) {
  for (const child of [...root.childNodes]) {
    if (owned.has(child)) continue;
    if (child.nodeType === 1 && (child as HTMLElement).matches(".fui-audio")) {
      const panel = (child as HTMLElement).querySelector<HTMLElement>(
        ".fui-audio-panel",
      );
      if (panel) {
        for (const trigger of (
          child as HTMLElement
        ).querySelectorAll<HTMLElement>(".fui-audio-toggle, .fui-audio-more"))
          trigger.hidden = true;
        panel.hidden = false;
        preferences.insertBefore(child, custom);
        continue;
      }
    }
    if (
      child.nodeType === 1 &&
      !(child as HTMLElement).matches(
        "button,input,select,a,details,[data-fui-menu-content]",
      ) &&
      !(child as HTMLElement).querySelector("button,input,select,a,details")
    ) {
      context.append(child);
      continue;
    }
    menu.body.append(child);
  }
}
export function orderMenuActions({ menu }: BarLayout) {
  for (const trigger of menu.body.querySelectorAll<HTMLElement>(
    ".fui-game-menu-trigger",
  ))
    trigger.textContent = "Game controls";
  // The ways out of a match (Back to lobby, Main menu) are the menu's first rows, not a level down under Game
  // controls where nobody finds them. The game menu still shows or hides them, and still runs them.
  const exits = [
    ...menu.body.querySelectorAll<HTMLElement>(".fui-game-menu-exit"),
  ];
  if (exits.length) menu.body.prepend(...exits);
}
