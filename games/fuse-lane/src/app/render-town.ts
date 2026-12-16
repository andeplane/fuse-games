import { el } from "fuse-ui";
import { PLACES } from "../game/index.js";
import { colorOf, sparkline, type ScreenModel } from "./presenter.js";
import { resultBar, resultReport } from "./result-report.js";
import type { TownScreen } from "./screen.js";
import { text, money } from "./screen-text.js";

function showGuide(town: TownScreen, next: ScreenModel, modal: boolean): void {
  town.surface.startupControls.update({
    round: `${next.hud?.week}:${next.hud?.name}`,
    visible: Boolean(
      next.hud && next.hud.timer > 0.9 && !next.hud.done && !modal,
    ),
    spectator: !next.seated && !town.viewer.local,
    display: town.viewer.display || next.layout === "tv",
  });
  town.briefing.briefingControls.update({
    round: next.briefing?.week ?? "",
    visible: Boolean(next.briefing),
    spectator: !next.seated && !town.viewer.local,
    display: town.viewer.display || next.layout === "tv",
  });
  town.round.handoffControls.update({
    round: `${next.handoff?.week}:${next.handoff?.name}`,
    visible: Boolean(next.handoff),
  });
  town.surface.game.classList.toggle("modal", modal);
}
function showStatus(town: TownScreen, next: ScreenModel, modal: boolean): void {
  // HUD.
  const h = next.hud;
  town.status.hud.classList.toggle("bare", !h || modal);
  for (const part of [
    town.status.youButton,
    town.status.cash,
    town.status.hudGoals.element,
    town.status.endWeek,
  ])
    part.hidden = !h || modal;
  if (h) {
    town.status.hud.style.setProperty("--player", h.color);
    town.status.dial.style.setProperty("--left", (1 - h.ring).toFixed(3));
    text(town.status.hoursText, String(Math.floor(h.hoursLeft)));
    text(
      town.status.weekLabel,
      town.viewer.local && next.scores.filter((s) => !s.bot).length > 1
        ? `${next.headline} · ${h.name}`
        : next.headline,
    );
    town.status.timerText.classList.toggle("low", h.timer > 0 && h.timer < 0.2);
    text(town.status.timerText, h.seconds ? `${h.seconds}s left` : "Week over");
    text(town.status.eventText, h.event.label);
    town.status.eventText.hidden = h.event.label === "";
    town.status.eventText.classList.toggle("warn", h.event.warn);
    // Keyed by player and week: a new turn, a new week's bills or a new match simply show.
    town.status.showCash(`${h.name}:${h.week}`, h.cash);
    text(town.status.bankValue, `bank ${money(h.bank)}`);
    town.status.hudGoals.render(h.goals, `${h.name}:${h.week}`);
    town.status.endWeek.disabled = !next.canEndWeek;
    text(town.status.endWeek, h.done ? "WEEK OVER" : "CALL IT A WEEK");
  }
  town.details.renderYou(next, modal);
}
function showPlaces(town: TownScreen, next: ScreenModel, modal: boolean): void {
  // Places (for keyboards).
  next.board.places.forEach((place, index) => {
    const go = town.surface.stripButtons[index]!;
    go.classList.toggle("here", place.here);
    go.disabled = !next.walk;
  });
  town.cards.renderPanel(next.panel, modal || town.profile.youOpen);
  // A controller's place buttons step aside for what opens over them (a place, you, Monday).
  town.surface.strip.hidden =
    next.layout === "controller" &&
    (modal || town.profile.youOpen || !town.building.panel.hidden);
  town.cards.showToast(next.toast);
  town.checklist.renderChecklist(
    next,
    modal || town.profile.youOpen || !town.building.panel.hidden,
  );
}
function showSuggestion(
  town: TownScreen,
  next: ScreenModel,
  modal: boolean,
): void {
  town.checklist.tip.hidden =
    !next.tip || modal || town.profile.youOpen || !town.building.panel.hidden;
  if (next.tip) {
    text(town.checklist.tipText, next.tip.text);
    town.checklist.tip.disabled = next.tip.place < 0 || !next.walk;
    town.checklist.tip.setAttribute(
      "aria-label",
      next.tip.place >= 0
        ? `Tip: ${next.tip.text} Tap to walk to ${PLACES[next.tip.place]!.name}.`
        : `Tip: ${next.tip.text}`,
    );
  }
}
function showScores(town: TownScreen, next: ScreenModel, modal: boolean): void {
  town.status.rivals.render(next.scores);
  town.building.panelStandings.render(next.scores);
  // An open panel covers the middle, so the rivals in the corners step aside (the panel shows them on phones).
  town.status.rivals.element.hidden =
    !(next.hud || next.layout === "tv") ||
    modal ||
    !town.building.panel.hidden ||
    !town.profile.you.hidden;
  town.checklist.waiting.hidden =
    !next.waiting || modal || town.profile.youOpen;
  if (next.waiting) text(town.checklist.waiting, next.waiting);
  town.checklist.tvBar.hidden = !next.tv || modal;
  if (next.tv) {
    text(town.checklist.tvHeadline, next.tv.headline);
    text(town.checklist.tvSeconds, `${next.tv.seconds}s`);
    text(town.checklist.tvLine, next.tv.line);
    town.checklist.tvFill.style.width = `${(next.tv.timer * 100).toFixed(1)}%`;
    town.checklist.tvBar.classList.toggle("low", next.tv.timer < 0.2);
  }
}
function updateNews(
  town: TownScreen,
  b: NonNullable<ScreenModel["briefing"]>,
): void {
  town.briefing.briefingTicker.replaceChildren(
    ...b.ticker.map((item) => {
      const chip = el("span", "", "fl-tick");
      chip.append(el("small", item.label), el("b", item.value));
      if (item.up !== undefined) chip.classList.add(item.up ? "up" : "down");
      return chip;
    }),
  );
  const points = sparkline(b.history, 300, 60);
  // The index over the last weeks: a line over a soft fill, green when it rose and coral when it fell.
  const trend =
    (b.history[b.history.length - 1] ?? 0) >= (b.history[0] ?? 0)
      ? "up"
      : "down";
  town.briefing.briefingChart.dataset.trend = trend;
  town.briefing.briefingChart.innerHTML = points
    ? `<small>CITY500 · last ${b.history.length} weeks</small><svg viewBox="0 -6 300 72" preserveAspectRatio="none" aria-label="City500 index, last weeks"><polygon points="0,66 ${points} 300,66" /><polyline points="${points}" /></svg>`
    : "";
  town.briefing.briefingHeadlines.replaceChildren(
    ...b.headlines.map((line) => el("li", line)),
  );
  town.briefing.briefingNotices.replaceChildren(
    ...b.notices.map((line) => el("li", line)),
  );
  town.briefing.briefingNotices.hidden = b.notices.length === 0;
}
function showBriefing(town: TownScreen, next: ScreenModel): void {
  // Briefing.
  town.briefing.briefing.hidden = !next.briefing;
  if (next.briefing) {
    const b = next.briefing;
    text(town.briefing.briefingTitle, `MONDAY · WEEK ${b.week}`);
    const key = JSON.stringify([b.ticker, b.headlines, b.notices, b.history]);
    if (town.briefing.briefing.dataset.key !== key) {
      town.briefing.briefing.dataset.key = key;
      updateNews(town, b);
    }
    town.briefing.readyButton.hidden = !next.seated && !town.viewer.local;
    town.briefing.readyButton.disabled = !next.readyEntry;
    text(
      town.briefing.readyButton,
      b.ready ? "READY ✓" : town.viewer.local ? "START THE WEEK" : "READY",
    );
    text(
      town.briefing.readyNote,
      town.viewer.local
        ? `Starts by itself in ${b.seconds}s`
        : `${b.readyCount}/${b.total} ready · the week starts in ${b.seconds}s`,
    );
  }
}
function showHandoff(town: TownScreen, next: ScreenModel): void {
  // Handoff.
  town.round.handoff.hidden = !next.handoff;
  if (next.handoff) {
    const ho = next.handoff;
    town.round.handoff.style.setProperty("--player", ho.color);
    if (town.round.handoffAvatar.dataset.avatar !== ho.avatar) {
      town.round.handoffAvatar.dataset.avatar = ho.avatar;
      town.round.handoffAvatar.replaceChildren(
        town.art.element(`avatar-${ho.avatar}-portrait`, 120, "fl-handoff-art"),
      );
    }
    text(town.round.handoffName, ho.name);
    text(town.round.handoffStep, `Week ${ho.week} · ${ho.step}`);
    text(town.round.handoffGo, `I'M ${ho.name.toUpperCase()}: START MY WEEK`);
    text(
      town.round.handoffNote,
      "Your clock starts when you tap. Hours you don't use are sleep.",
    );
  }
}
function showResult(town: TownScreen, next: ScreenModel): void {
  // Result. A newcomer who still owes the room a name keeps the page's name card in reach.
  const result = next.askName ? undefined : next.result;
  town.round.liveResults.render(result, {
    friends: town.hooks.friends,
    report: (result, friend) =>
      resultReport(result, { color: colorOf, friend }),
    bar: resultBar,
  });
}
export function createTownRenderer(town: TownScreen) {
  function render(next: ScreenModel): void {
    town.actions.model = next;
    town.surface.game.dataset.layout = next.layout;
    const modal = Boolean(next.briefing || next.handoff || next.result);
    showGuide(town, next, modal);
    showStatus(town, next, modal);
    showPlaces(town, next, modal);
    showSuggestion(town, next, modal);
    showScores(town, next, modal);
    showBriefing(town, next);
    showHandoff(town, next);
    showResult(town, next);
  }
  return render;
}
