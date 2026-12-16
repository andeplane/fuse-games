import { button as makeButton, elementsFor } from "fuse-ui";
import type { SettingsOptions } from "./settings.js";
import type { Prefs } from "./prefs.js";

/** Ids for the labels of one panel; a second panel in the same document gets its own. */
let panels = 0;

export function createControls(
  options: SettingsOptions,
  actions: {
    render(): void;
    change(next: Prefs): void;
    disposed(): boolean;
  },
) {
  const doc = options.document,
    el = elementsFor(doc),
    // Every button carries the shared class: its rules outrank the page's `.fui-app button` wherever the panel sits.
    button = (text: string, className: string) =>
      makeButton(text, `fm-settings-button ${className}`, doc),
    uid = `fm-settings-${++panels}`;

  const section = (title: string) => {
    const result = el("section", "", "fm-settings-section");
    result.setAttribute("aria-label", title);
    result.append(el("h3", title.toUpperCase(), "fm-settings-heading"));
    return result;
  };
  return { options, ...actions, el, button, uid, section };
}
export type Controls = ReturnType<typeof createControls>;
