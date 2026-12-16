import { button, el } from "fuse-ui";
import { type PanelModel } from "./presenter.js";
import type { TownScreen } from "./screen.js";
import { createStandings } from "./standings.js";
export function createBuildingPanel(town: TownScreen) {
  // ---- the middle of the board: every panel and card opens here ----
  const centre = el("div", "", "fl-centre");

  const panel = el("section", "", "fl-panel"),
    panelHead = el("header", "", "fl-panel-head"),
    panelKeeper = el("div", "", "fl-keeper"),
    panelName = el("h2", "", "fl-banner"),
    panelGreeting = el("p", "", "fl-greeting"),
    panelBuilding = el("div", "", "fl-panel-building"),
    panelClose = button("×", "fl-close"),
    panelBody = el("div", "", "fl-panel-body");
  panelClose.setAttribute("aria-label", "Back to the street");
  const panelTitles = el("div", "", "fl-panel-titles");
  panelTitles.append(panelName, panelGreeting);
  panelBuilding.setAttribute("aria-hidden", "true");
  panelHead.append(panelKeeper, panelTitles, panelBuilding, panelClose);
  const panelStandings = createStandings(town.art, "fl-panel-standings");
  panel.append(panelHead, panelStandings.element, panelBody);
  panel.hidden = true;
  let hiddenPanel = "",
    panelKey = "";
  const panelId = (view: PanelModel) => `${town.viewer.me}:${view.place}`;
  panelClose.onclick = () => hidePanel();
  function hidePanel(): void {
    if (town.actions.model?.panel)
      hiddenPanel = panelId(town.actions.model.panel);
    panel.hidden = true;
  }
  return {
    centre,
    panel,
    get hiddenPanel() {
      return hiddenPanel;
    },
    set hiddenPanel(value: typeof hiddenPanel) {
      hiddenPanel = value;
    },
    panelId,
    get panelKey() {
      return panelKey;
    },
    set panelKey(value: typeof panelKey) {
      panelKey = value;
    },
    panelBody,
    panelKeeper,
    panelBuilding,
    panelName,
    panelGreeting,
    panelStandings,
    hidePanel,
  };
}
