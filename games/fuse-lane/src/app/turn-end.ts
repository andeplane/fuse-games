import {
  button,
  createLiveResults,
  createResultsScreen,
  createRoundControls,
  el,
} from "fuse-ui";
import { TOWN_CONTROLS, TOWN_GOAL } from "./control-guide.js";
import type { TownScreen } from "./screen.js";
export function createTurnEnd(town: TownScreen) {
  // Hot-seat handoff: the next player's card; the last player's HUD and panels are gone.
  const handoff = el("section", "", "fl-sheet fl-handoff"),
    handoffAvatar = el("div", "", "fl-handoff-avatar"),
    handoffPass = el("p", "PASS THE DEVICE TO", "fl-handoff-pass"),
    handoffName = el("h2", "", "fl-handoff-name"),
    handoffStep = el("p", "", "fl-handoff-step"),
    handoffGo = button("", "fl-primary fl-handoff-go"),
    handoffNote = el("p", "", "fl-handoff-note");
  const handoffControls = createRoundControls({
    controls: TOWN_CONTROLS,
    touchControls: TOWN_CONTROLS,
    goal: TOWN_GOAL,
  });
  handoff.append(
    handoffAvatar,
    handoffPass,
    handoffName,
    handoffStep,
    handoffControls.element,
    handoffGo,
    handoffNote,
  );
  handoff.hidden = true;
  handoffGo.onclick = () => town.surface.play(town.actions.model?.readyEntry);

  // Result: the shared results screen over the page, on a phone controller and the TV too.
  const results = createResultsScreen({
    document,
    ...(town.hooks.leave
      ? { onBack: town.hooks.leave, backText: "Leave" }
      : {}),
    onAction: (id) =>
      id === "rematch" ? town.hooks.again() : town.hooks.back(),
  });
  const liveResults = createLiveResults(results);

  town.building.centre.append(
    town.building.panel,
    town.profile.you,
    town.briefing.briefing,
    handoff,
  );
  const toast = el("div", "", "fl-toast");
  toast.hidden = true;
  return {
    toast,
    handoffControls,
    handoff,
    handoffAvatar,
    handoffName,
    handoffStep,
    handoffGo,
    handoffNote,
    liveResults,
    results,
  };
}

export function createWeeklyBriefing(town: TownScreen) {
  // Monday briefing.
  const briefing = el("section", "", "fl-sheet fl-briefing"),
    briefingTitle = el("h2", "", "fl-banner"),
    briefingTicker = el("div", "", "fl-ticker"),
    briefingChart = el("div", "", "fl-chart"),
    briefingHeadlines = el("ul", "", "fl-headlines"),
    briefingNotices = el("ul", "", "fl-notices"),
    readyButton = button("READY", "fl-primary fl-ready"),
    readyNote = el("p", "", "fl-ready-note");
  const briefingBody = el("div", "", "fl-sheet-body");
  const briefingControls = createRoundControls({
    controls: TOWN_CONTROLS,
    touchControls: TOWN_CONTROLS,
    goal: TOWN_GOAL,
  });
  briefingBody.append(
    briefingControls.element,
    briefingTicker,
    briefingChart,
    briefingHeadlines,
    briefingNotices,
  );
  const briefingFoot = el("footer", "", "fl-sheet-foot");
  briefingFoot.append(readyNote, readyButton);
  briefing.append(briefingTitle, briefingBody, briefingFoot);
  briefing.hidden = true;
  readyButton.onclick = () => town.surface.play(town.actions.model?.readyEntry);
  return {
    briefing,
    briefingControls,
    briefingTitle,
    briefingTicker,
    briefingChart,
    briefingHeadlines,
    briefingNotices,
    readyButton,
    readyNote,
  };
}
