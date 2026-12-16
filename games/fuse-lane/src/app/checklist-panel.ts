import { button, el } from "fuse-ui";
import { PLACES } from "../game/index.js";
import { SHORT } from "./layout.js";
import { type ScreenModel } from "./presenter.js";
import type { TownScreen } from "./screen.js";
import { text } from "./screen-text.js";
function stepButton(
  town: TownScreen,
  item: NonNullable<ScreenModel["checklist"]>["items"][number],
  canWalk: boolean,
): HTMLElement {
  const row = el("li", "", item.done ? "done" : "");
  const go = button("", "fl-checklist-step");
  go.append(el("i", item.done ? "✓" : "", "fl-checklist-mark"), item.label);
  go.disabled = item.done || !canWalk;
  go.setAttribute(
    "aria-label",
    item.done
      ? `${item.label}: done`
      : `${item.label}: walk to ${PLACES[item.place]!.name}`,
  );
  go.onclick = () => town.actions.walk(item.place);
  row.append(go);
  return row;
}
function checklistOpen(
  town: TownScreen,
  checklist: HTMLElement,
  preferred: boolean | undefined,
): boolean {
  // Until the player chooses, it starts open on a wide screen and folded on a phone, upright (the layout's
  // `compact`, where the map is narrow) or on its side (`short`, where it is low).
  const box = town.surface.game.getBoundingClientRect();
  // It stands on the fourth rival's card (bottom left, wide screens) rather than covering it.
  const rival =
    town.status.rivals.element.querySelector<HTMLElement>('[data-corner="3"]');
  checklist.style.setProperty(
    "--fl-under",
    `${rival?.offsetHeight ? rival.offsetHeight + 8 : 0}px`,
  );
  return (
    preferred ??
    !((box.width < 700 && box.height > box.width) || box.height < SHORT)
  );
}
function createStatusNotes(town: TownScreen) {
  // The most pressing tip, on the board while you stand in the street; a tap walks you there.
  const tip = button("", "fl-tip"),
    tipText = el("span", "", "fl-tip-text");
  tip.append(el("b", "TIP", "fl-tip-badge"), tipText);
  tip.hidden = true;
  tip.onclick = () => {
    const place = town.actions.model?.tip?.place ?? -1;
    if (place >= 0) town.actions.walk(place);
  };

  // Online, once your week is over: who it still waits for, where the tip was.
  const waiting = el("p", "", "fl-waiting");
  waiting.setAttribute("role", "status");
  waiting.hidden = true;

  // The shared screen's clock: the week, the seconds left, how many are done, and how to join.
  const tvBar = el("section", "", "fl-tvbar"),
    tvHeadline = el("strong", "", "fl-tv-week"),
    tvSeconds = el("b", "", "fl-tv-seconds"),
    tvLine = el("span", "", "fl-tv-line"),
    tvMeter = el("i", "", "fl-tv-meter"),
    tvFill = el("b");
  tvMeter.append(tvFill);
  const tvWords = el("span", "", "fl-tv-words");
  tvWords.append(tvHeadline, tvLine);
  tvBar.append(tvSeconds, tvWords, tvMeter);
  if (town.hooks.tvNote)
    tvBar.append(el("small", town.hooks.tvNote, "fl-tv-note"));
  tvBar.hidden = true;
  return {
    tip,
    waiting,
    tvBar,
    tipText,
    tvHeadline,
    tvSeconds,
    tvLine,
    tvFill,
  };
}
export function createChecklistPanel(town: TownScreen) {
  // The "Getting started" checklist: a corner card that ticks itself off; a tap on a step walks you there.
  const checklist = el("section", "", "fl-checklist"),
    checkHead = button("", "fl-checklist-head"),
    checkTitle = el("strong", "", "fl-checklist-title"),
    checkCount = el("span", "", "fl-checklist-count"),
    checkClose = button("×", "fl-checklist-close"),
    checkItems = el("ul", "", "fl-checklist-items");
  checkHead.append(checkTitle, checkCount);
  checkClose.setAttribute("aria-label", "Hide the checklist");
  checklist.append(checkHead, checkClose, checkItems);
  checklist.hidden = true;
  let checkOpen: boolean | undefined,
    checkKey = "";
  // Hidden or shown here, ahead of the model catching up.
  const checkHidden = new Map<string, boolean>();
  const hideList = (hidden: boolean): void => {
    const owner = town.actions.model?.checklist?.owner;
    if (owner === undefined) return;
    checkHidden.set(owner, hidden);
    town.hooks.checklist?.hide(owner, hidden);
    if (hidden)
      town.cards.flash("Checklist hidden. Tap the clock to bring it back.");
    else town.profile.youOpen = false;
    if (town.actions.model) town.render(town.actions.model);
  };
  checkHead.onclick = () => {
    checkOpen = !checklist.classList.contains("open");
    town.hooks.checklist?.fold(checkOpen);
    if (town.actions.model) town.render(town.actions.model);
  };
  checkClose.onclick = () => hideList(true);
  town.profile.youShowList.onclick = () => hideList(false);
  function renderChecklist(next: ScreenModel, covered: boolean): void {
    const list = next.checklist;
    const hidden = list ? (checkHidden.get(list.owner) ?? list.hidden) : false;
    town.profile.youShowList.hidden = !hidden;
    checklist.hidden = !list || covered || hidden;
    town.surface.game.classList.toggle("listed", !checklist.hidden);
    if (!list || checklist.hidden) return;
    const open = checklistOpen(town, checklist, checkOpen ?? list.open);
    text(checkTitle, list.complete ? "All set!" : "Getting started");
    text(checkCount, `${list.done}/${list.total}`);
    checkHead.setAttribute("aria-expanded", String(open));
    checklist.classList.toggle("open", open);
    checklist.classList.toggle("complete", list.complete);
    checkItems.hidden = !open;
    const key = JSON.stringify([list.items, Boolean(next.walk)]);
    if (key === checkKey) return;
    checkKey = key;
    checkItems.replaceChildren(
      ...list.items.map((item) => {
        return stepButton(town, item, Boolean(next.walk));
      }),
    );
  }

  return { checklist, renderChecklist, ...createStatusNotes(town) };
}
