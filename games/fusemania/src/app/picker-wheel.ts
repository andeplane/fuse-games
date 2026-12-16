import type { PickerUI } from "./picker-elements.js";
import type { Carousel } from "./picker-rows.js";
import { badgeText, sortSongs } from "./song-sort.js";
import { createSorter } from "./song-order-dialog.js";
import { place, fetchNear } from "./picker-rows.js";
import { createPackPicker } from "./picker-packs.js";
import { bindGestures } from "./picker-gestures.js";
const isButton = (node: unknown): node is HTMLElement =>
  !!node && (node as Element).tagName === "BUTTON";

function selectedIndex(ui: PickerUI, nav: Carousel) {
  const song = ui.shown?.song;
  return song === undefined
    ? -1
    : nav.order.findIndex((row) => row.song.id === song);
}
function createScrub(
  ui: PickerUI,
  nav: Carousel,
  sorter: ReturnType<typeof createSorter>,
) {
  const { root, options, el, write } = ui;
  const { packs } = nav;
  // The slider under the carousel: one stop for each song in the carousel's order, and a badge over the thumb with
  // what the order is by (the title's letter, a meter, a BPM, a pack). Dragging it turns the carousel.
  const scrub = el("div", "", "fm-picker-scrub");
  const slider = el("input", "", "fm-picker-slider") as HTMLInputElement;
  slider.type = "range";
  slider.min = "0";
  slider.step = "1";
  slider.setAttribute("aria-label", "Song position");
  const badge = el("span", "", "fm-picker-badge");
  badge.setAttribute("aria-hidden", "true");
  scrub.append(slider, badge);
  slider.addEventListener("input", () => {
    if (!ui.shown?.host) return;
    const id = nav.order[Number(slider.value)]?.song.id;
    if (id && id !== ui.shown.song) options.onSong(id);
    // Until the choice comes back the thumb stays where the drag put it; the badge follows it.
    syncScrub(Number(slider.value));
  });
  // A button that was clicked or tapped does not keep the focus ring: the keys are the carousel's, Enter plays.
  root.addEventListener("click", (event) => {
    const target = event.target;
    if (event.detail > 0 && isButton(target)) target.blur();
  });
  // The slider is for a finger or a mouse: the keys are the carousel's, so it never keeps the focus.
  slider.tabIndex = -1;
  const release = () => {
    slider.blur();
    // Whatever the room made of the drag, the thumb ends on the song that is selected.
    syncScrub();
  };
  slider.addEventListener("pointerup", release);
  slider.addEventListener("pointercancel", release);
  /** Puts the thumb and the badge on `index` of the carousel's order, or on the selected song. */
  function syncScrub(index?: number) {
    const at = index ?? selectedIndex(ui, nav);
    const last = Math.max(0, nav.order.length - 1);
    const clamped = Math.min(Math.max(at, 0), last);
    slider.max = String(last);
    if (slider.value !== String(clamped)) slider.value = String(clamped);
    const row = nav.order[clamped];
    if (row) {
      const text = badgeText(row.song, sorter.current(), packs[row.pack]?.name);
      write(badge, text);
      slider.setAttribute(
        "aria-valuetext",
        `${clamped + 1} of ${nav.order.length}, ${row.song.title}`,
      );
    }
    scrub.style.setProperty(
      "--fm-scrub",
      String(last === 0 ? 0 : clamped / last),
    );
  }
  return { slider, scrub, syncScrub };
}
function stepButtons({ push }: PickerUI, stepSong: (by: number) => boolean) {
  const before = push("fm-picker-step fm-picker-prev"),
    after = push("fm-picker-step fm-picker-next");
  before.setAttribute("aria-label", "Previous song");
  after.setAttribute("aria-label", "Next song");
  before.disabled = after.disabled = true;
  before.addEventListener("click", () => stepSong(-1));
  after.addEventListener("click", () => stepSong(1));
  return { before, after };
}
function carouselSorter(ui: PickerUI, nav: Carousel, syncScrub: () => void) {
  const { options, root } = ui;
  const { list, rows } = nav;
  const packed = nav.order.map((row) => row.song);
  return createSorter({
    document: options.document,
    root,
    canSort: () => !!ui.shown?.host,
    /** Reorders the carousel and keeps the selected song in the middle. */
    apply(sort) {
      const sorted = sortSongs(packed, sort);
      nav.order = sorted.map((song) => rows.get(song.id)!);
      list.append(...nav.order.map((row) => row.element));
      syncScrub();
      if (ui.shown) {
        place(nav, ui.shown.song);
        if (ui.shown.host) fetchNear(nav);
      }
    },
  });
}
export function buildWheel(ui: PickerUI, nav: Carousel) {
  const { root, options, el } = ui;
  const { wheel, list } = nav;
  const { before, after } = stepButtons(ui, stepSong);
  const { tabs, packShell, stepPack, highlight, enable } = createPackPicker(
    ui,
    nav,
  );
  const top = el("div", "", "fm-picker-top"),
    tools = el("div", "", "fm-picker-tools");
  const sorter = carouselSorter(ui, nav, () => syncScrub());
  tools.append(sorter.button, ...(options.tools ?? []));
  // The sort button is a host's: until the picker is shown to one, an empty strip stays hidden.
  sorter.button.hidden = true;
  tools.hidden = !options.tools?.length;
  top.append(tabs, tools);

  const { slider, scrub, syncScrub } = createScrub(ui, nav, sorter);
  wheel.append(top, before, list, after, scrub);

  bindGestures(nav, stepSong);
  function stepSong(by: number) {
    return jumpToSong(ui, nav, by);
  }
  function setHost(host: boolean) {
    root.dataset.host = String(host);
    if (host) list.removeAttribute("aria-disabled");
    else list.setAttribute("aria-disabled", "true");
    before.disabled = after.disabled = slider.disabled = !host;
    enable(host);
    sorter.button.hidden = !host || nav.order.length < 2;
    tools.hidden = !options.tools?.length && sorter.button.hidden;
    if (!host) {
      sorter.close();
      if (packShell.dialog.open) packShell.dialog.close();
    }
  }
  return {
    setHost,
    syncScrub,
    stepPack,
    stepSong,
    highlight,
    dialogOpen: () => sorter.isOpen() || packShell.dialog.open,
  };
}

function jumpToSong(ui: PickerUI, nav: Carousel, by: number): boolean {
  const { options } = ui;
  if (!ui.shown?.host) return false;
  const at = selectedIndex(ui, nav);
  const to =
    at < 0
      ? by > 0
        ? 0
        : nav.order.length - 1
      : (at + by + nav.order.length) % nav.order.length;
  const id = nav.order[to]!.song.id;
  if (id !== ui.shown.song) options.onSong(id);
  return true;
}
