import { button, el } from "fuse-ui";
import { PLACES } from "../game/index.js";
import {
  toastTracker,
  type Card,
  type PanelModel,
  type ScreenModel,
} from "./presenter.js";
import type { TownScreen } from "./screen.js";
import { text } from "./screen-text.js";
function renderCard(town: TownScreen, card: Card): HTMLElement {
  const root = button("", "fl-card");
  root.disabled = !card.enabled || !card.entry;
  root.dataset.key = card.key;
  const body = el("span", "", "fl-card-body");
  body.append(el("strong", card.title, "fl-card-title"));
  if (card.detail) body.append(el("small", card.detail, "fl-card-detail"));
  if (card.note) body.append(el("em", card.note, "fl-card-note"));
  const meta = el("span", "", "fl-card-meta");
  if (card.price) meta.append(el("b", card.price, "fl-card-price"));
  if (card.hours) meta.append(el("i", card.hours, "fl-card-hours"));
  root.append(
    town.art.element(card.icon || "ui-week", 40, "fl-card-icon"),
    body,
    meta,
  );
  root.onclick = () => town.surface.play(card.entry);
  return root;
}
function renderSection(
  town: TownScreen,
  section: PanelModel["sections"][number],
  inRows: (cards: Card[]) => Card[],
): HTMLElement {
  const block = el("section", "", "fl-section");
  block.append(el("h3", section.title));
  if (section.info) block.append(el("p", section.info, "fl-section-info"));
  if (section.items?.length) {
    const list = el("ul", "", "fl-belongings");
    for (const item of section.items) {
      const row = el("li");
      row.append(town.art.element(item.icon, 32), el("span", item.name));
      list.append(row);
    }
    block.append(list);
  } else if (section.items) {
    block.append(el("p", "No appliances or gadgets yet.", "fl-section-info"));
  }
  if (section.cards.length) {
    const grid = el("div", "", "fl-cards");
    grid.append(...inRows(section.cards).map((card) => renderCard(town, card)));
    block.append(grid);
  }
  return block;
}
function replaceKeeper(town: TownScreen, view: PanelModel): void {
  if (town.building.panelKeeper.dataset.art !== view.keeper) {
    town.building.panelKeeper.dataset.art = view.keeper;
    town.building.panelKeeper.replaceChildren(
      town.art.element(view.keeper, 72, "fl-keeper-art"),
    );
  }
  const building = `building-${PLACES[view.place]?.id ?? ""}`;
  if (town.building.panelBuilding.dataset.art !== building) {
    town.building.panelBuilding.dataset.art = building;
    town.building.panelBuilding.replaceChildren(town.art.element(building, 88));
  }
  text(town.building.panelName, view.name);
  text(town.building.panelGreeting, view.greeting);
}
export function createOfferCards(town: TownScreen) {
  // While you stay at a place its cards keep the rows they had when you arrived: a hire that qualifies you for more
  // jobs doesn't shuffle the postings under your finger. Cards that appear later go after.
  const cardRow = new Map<string, number>();
  const inRows = (cards: Card[]): Card[] => {
    for (const card of cards)
      if (!cardRow.has(card.key)) cardRow.set(card.key, cardRow.size);
    return [...cards].sort((a, b) => cardRow.get(a.key)! - cardRow.get(b.key)!);
  };
  function renderPanel(view: PanelModel | undefined, blocked: boolean): void {
    if (
      !view ||
      town.building.hiddenPanel === town.building.panelId(view) ||
      blocked
    ) {
      town.building.panel.hidden = true;
      if (!view) {
        town.building.hiddenPanel = "";
        cardRow.clear();
      }
      return;
    }
    town.building.panel.hidden = false;
    const key = JSON.stringify(view);
    if (key === town.building.panelKey) return;
    const scroll = town.building.panelBody.scrollTop,
      same = town.building.panel.dataset.place === String(view.place);
    town.building.panelKey = key;
    if (!same) cardRow.clear();
    town.building.panel.dataset.place = String(view.place);
    replaceKeeper(town, view);
    town.building.panelBody.replaceChildren(
      ...view.sections.map((section) => {
        return renderSection(town, section, inRows);
      }),
    );
    if (same) town.building.panelBody.scrollTop = scroll;
    else {
      // Walking in: the keeper pops up, says hello, the building drops in and the cards follow one by one.
      town.building.panelBody
        .querySelectorAll<HTMLElement>(".fl-card")
        .forEach((card, k) =>
          card.style.setProperty("--k", String(Math.min(k, 10))),
        );
      town.building.panel.classList.remove("entering");
      void town.building.panel.offsetWidth;
      town.building.panel.classList.add("entering");
      clearTimeout(enteringTimer);
      enteringTimer = setTimeout(
        () => town.building.panel.classList.remove("entering"),
        1000,
      );
    }
  }
  let enteringTimer: ReturnType<typeof setTimeout> | undefined;

  const freshToast = toastTracker();
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function flash(message: string, bad = false): void {
    text(town.round.toast, message);
    town.round.toast.dataset.tone = bad ? "warn" : "good";
    town.round.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (town.round.toast.hidden = true), 2600);
  }
  function showToast(next: ScreenModel["toast"]): void {
    if (next && freshToast(next)) flash(next.text, next.bad);
  }
  return { flash, renderPanel, showToast };
}
