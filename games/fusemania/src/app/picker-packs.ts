import { createDialog } from "fuse-ui";
import type { PickerUI } from "./picker-elements.js";
import type { Carousel } from "./picker-rows.js";
type Tab = { index: number; name: string; element: HTMLButtonElement };
function bindPackKeys(
  packShell: ReturnType<typeof createDialog>,
  packTabs: Tab[],
) {
  // The dialog owns every key while it is open: the carousel behind it must not turn.
  packShell.dialog.addEventListener("keydown", (event) => {
    event.stopPropagation();
    const at = packTabs.findIndex((tab) => tab.element === event.target);
    const by =
      event.code === "ArrowUp" || event.code === "KeyW"
        ? -1
        : event.code === "ArrowDown" || event.code === "KeyS"
          ? 1
          : 0;
    if (by === 0 || packTabs.length === 0) return;
    packTabs[
      (Math.max(at, 0) + by + packTabs.length) % packTabs.length
    ]!.element.focus();
    event.preventDefault();
  });
}
function packButtons({ el, root, push, options }: PickerUI) {
  // The packs: one button with the current pack's name, an arrow on each side for the previous and next pack, and
  // a list of every pack behind the button.
  const tabs = el("div", "", "fm-picker-packs");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Song packs");
  const packBefore = push("fm-picker-pack-step fm-picker-pack-prev"),
    packAfter = push("fm-picker-pack-step fm-picker-pack-next"),
    packButton = push("fm-picker-pack");
  packBefore.setAttribute("aria-label", "Previous pack");
  packAfter.setAttribute("aria-label", "Next pack");
  packBefore.textContent = "\u25C0";
  packAfter.textContent = "\u25B6";
  packButton.setAttribute("aria-haspopup", "dialog");
  const packLabel = el("span", "", "fm-picker-pack-name");
  packButton.append(packLabel, el("span", "\u25BE", "fm-picker-pack-caret"));
  const packShell = createDialog({
    title: "SONG PACKS",
    document: options.document,
    classes: { root: "fui-dialog fm-sort-dialog fm-pack-dialog" },
  });
  const packGroup = el("div", "", "fm-sort-options");
  packGroup.setAttribute("role", "radiogroup");
  packGroup.setAttribute("aria-label", "Song pack");
  packShell.body.append(packGroup);
  root.append(packShell.dialog);
  return {
    tabs,
    packBefore,
    packAfter,
    packButton,
    packLabel,
    packShell,
    packGroup,
  };
}
function packOptions(
  ui: PickerUI,
  nav: Carousel,
  { packGroup, packShell }: ReturnType<typeof packButtons>,
) {
  const { options, push } = ui;
  const { rows, packs } = nav;
  const packTabs = packs.flatMap((pack, index) => {
    if (!nav.order.some((row) => row.pack === index)) return [];
    const element = push("fm-sort-option fm-pack-option");
    element.setAttribute("role", "radio");
    element.setAttribute("aria-checked", "false");
    element.textContent = pack.name;
    element.addEventListener("click", () => {
      if (packShell.dialog.open) packShell.dialog.close();
      const first = nav.order.find((row) => row.pack === index);
      if (first && ui.shown?.host && rows.get(ui.shown.song)?.pack !== index)
        options.onSong(first.song.id);
    });
    packGroup.append(element);
    return [{ index, name: pack.name, element }];
  });
  return packTabs;
}
function bindPackDialog(
  ui: PickerUI,
  nav: Carousel,
  packTabs: Tab[],
  { packButton, packShell }: ReturnType<typeof packButtons>,
) {
  const { rows } = nav;
  // Opened by the keyboard, the focus goes back to the button; after a mouse or a touch nothing stays lit.
  let packByKeyboard = false;
  packShell.dialog.addEventListener("close", () => {
    if (packByKeyboard) packButton.focus();
    else packButton.blur();
  });
  packButton.addEventListener("click", (event) => {
    if (!ui.shown?.host) return;
    packByKeyboard = event.detail === 0;
    const dialog = packShell.dialog;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    const current = rows.get(ui.shown.song)?.pack;
    (
      packTabs.find((tab) => tab.index === current) ?? packTabs[0]
    )?.element.focus();
  });
  bindPackKeys(packShell, packTabs);
}
function selectPack(packTabs: Tab[], pack: number | undefined) {
  for (const tab of packTabs) {
    const selected = String(tab.index === pack);
    if (tab.element.getAttribute("aria-checked") !== selected)
      tab.element.setAttribute("aria-checked", selected);
  }
}
export function createPackPicker(ui: PickerUI, nav: Carousel) {
  const { write } = ui;
  const buttons = packButtons(ui);
  const { tabs, packBefore, packAfter, packButton, packLabel, packShell } =
    buttons;
  const packTabs = packOptions(ui, nav, buttons);
  bindPackDialog(ui, nav, packTabs, buttons);
  // A click leaves no ring behind: Enter then starts the song, not the arrow again.
  for (const step of [packBefore, packAfter])
    step.addEventListener("click", (event) => {
      stepPack(step === packBefore ? -1 : 1);
      if (event.detail !== 0) step.blur();
    });
  tabs.append(packBefore, packButton, packAfter);
  tabs.hidden = packTabs.length === 0;
  packBefore.hidden = packAfter.hidden = packTabs.length < 2;
  write(packLabel, "PACKS");
  packButton.disabled = packBefore.disabled = packAfter.disabled = true;
  function stepPack(by: number) {
    return jumpToPack(ui, nav, packTabs, by);
  }
  function highlight(pack: number | undefined, packName: HTMLElement) {
    selectPack(packTabs, pack);
    const packNow = packTabs.find((tab) => tab.index === pack)?.name;
    write(packName, packNow ?? "");
    write(packLabel, packNow ?? "PACKS");
    packButton.setAttribute(
      "aria-label",
      `Song pack${packNow ? `, now ${packNow}` : "s"}`,
    );
  }
  function enable(host: boolean) {
    for (const tab of packTabs) tab.element.disabled = !host;
    packButton.disabled = packBefore.disabled = packAfter.disabled = !host;
  }
  return { tabs, packShell, stepPack, highlight, enable };
}

/** To the first song of the pack before or after the selected song's. */
function jumpToPack(
  ui: PickerUI,
  nav: Carousel,
  packTabs: Tab[],
  by: number,
): boolean {
  const { rows } = nav;
  const { options } = ui;
  // One pack has nowhere to jump to: the key stays the page's.
  if (!ui.shown?.host || packTabs.length < 2) return false;
  const pack = rows.get(ui.shown.song)?.pack;
  const at = packTabs.findIndex((tab) => tab.index === pack);
  const to =
    at < 0
      ? by > 0
        ? 0
        : packTabs.length - 1
      : (at + by + packTabs.length) % packTabs.length;
  const id = nav.order.find((row) => row.pack === packTabs[to]!.index)?.song.id;
  if (id && id !== ui.shown.song && to !== at) options.onSong(id);
  return true;
}
