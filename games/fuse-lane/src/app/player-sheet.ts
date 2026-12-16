import { type ScreenModel } from "./presenter.js";
import { text, money } from "./screen-text.js";
import { button, el } from "fuse-ui";
import type { TownScreen } from "./screen.js";
import { createGoalBars } from "./standings.js";
export function createPlayerSheet(town: TownScreen) {
  // The "you" panel: what the HUD leaves out.
  const you = el("section", "", "fl-panel fl-you"),
    youHead = el("header", "", "fl-panel-head"),
    youFace = el("div", "", "fl-keeper fl-you-face"),
    youName = el("h2", "", "fl-banner"),
    youWhere = el("p", "", "fl-greeting"),
    youClose = button("×", "fl-close"),
    youBody = el("div", "", "fl-panel-body"),
    youMoney = el("div", "", "fl-you-money"),
    youJob = el("p", "", "fl-job"),
    youChips = el("div", "", "fl-chips"),
    youNews = el("ul", "", "fl-news"),
    youTips = el("section", "", "fl-tips"),
    youTipList = el("ul"),
    youShowList = button("Show the checklist", "fl-show-checklist"),
    youGoals = createGoalBars(town.art, "fl-you-goals");
  youTips.append(el("h3", "Tips", "fl-tips-title"), youTipList);
  youClose.setAttribute("aria-label", "Close");
  const youTitles = el("div", "", "fl-panel-titles");
  youTitles.append(youName, youWhere);
  youHead.append(youFace, youTitles, youClose);
  youBody.append(
    youMoney,
    youJob,
    youChips,
    youTips,
    youShowList,
    youGoals.element,
    youNews,
  );
  you.id = "fl-player-status";
  town.status.youButton.setAttribute("aria-controls", you.id);
  town.status.youButton.setAttribute("aria-expanded", "false");
  you.append(youHead, youBody);
  you.hidden = true;
  let youOpen = false,
    newsSeen = "";
  town.status.youButton.onclick = () => {
    youOpen = !youOpen;
    if (town.actions.model) town.render(town.actions.model);
  };
  youClose.onclick = () => {
    youOpen = false;
    if (town.actions.model) town.render(town.actions.model);
  };
  return {
    you,
    get youOpen() {
      return youOpen;
    },
    set youOpen(value: typeof youOpen) {
      youOpen = value;
    },
    youShowList,
    get newsSeen() {
      return newsSeen;
    },
    set newsSeen(value: typeof newsSeen) {
      newsSeen = value;
    },
    youName,
    youWhere,
    youFace,
    youMoney,
    youJob,
    youChips,
    youNews,
    youTipList,
    youTips,
    youGoals,
  };
}

export function createPlayerDetails(town: TownScreen) {
  function renderYou(next: ScreenModel, modal: boolean): void {
    const h = next.hud;
    if (!h) {
      town.profile.youOpen = false;
      town.profile.you.hidden = true;
      town.status.youButton.setAttribute("aria-expanded", "false");
      return;
    }
    // This week's private news opens the panel once.
    const newsKey = `${h.week}:${h.name}:${h.notices.join("|")}`;
    town.status.badge.hidden = h.notices.length === 0;
    if (h.notices.length && newsKey !== town.profile.newsSeen && !modal) {
      town.profile.newsSeen = newsKey;
      town.profile.youOpen = true;
    }
    town.profile.you.hidden = !town.profile.youOpen || modal;
    town.status.youButton.setAttribute(
      "aria-expanded",
      String(!town.profile.you.hidden),
    );
    if (town.profile.you.hidden) return;
    text(town.profile.youName, h.name);
    text(town.profile.youWhere, h.where);
    const mine = next.scores.find((score) => score.you);
    const avatar = mine?.avatar ?? "fox";
    if (town.profile.youFace.dataset.avatar !== avatar) {
      town.profile.youFace.dataset.avatar = avatar;
      town.profile.youFace.replaceChildren(
        town.art.element(`avatar-${avatar}-portrait`, 72),
      );
    }
    const moneyKey = `${h.cash}:${h.bank}:${Math.floor(h.hoursLeft)}`;
    if (town.profile.youMoney.dataset.key !== moneyKey) {
      town.profile.youMoney.dataset.key = moneyKey;
      town.profile.youMoney.replaceChildren(
        el("span", `Cash ${money(h.cash)}`),
        el("span", `Bank ${money(h.bank)}`),
        el("span", `${Math.floor(h.hoursLeft)} hours left`),
      );
    }
    text(town.profile.youJob, h.job);
    const chipKey = JSON.stringify([h.chips, h.notices, h.tips]);
    if (town.profile.youChips.dataset.key !== chipKey) {
      town.profile.youChips.dataset.key = chipKey;
      town.profile.youChips.replaceChildren(
        ...h.chips.map((chip) =>
          el("span", chip.label, chip.warn ? "fl-chip warn" : "fl-chip"),
        ),
      );
      town.profile.youNews.replaceChildren(
        ...h.notices.map((line) => el("li", line)),
      );
      town.profile.youNews.hidden = h.notices.length === 0;
      town.profile.youTipList.replaceChildren(
        ...h.tips.map((line) => el("li", line)),
      );
      town.profile.youTips.hidden = h.tips.length === 0;
    }
    town.profile.youGoals.render(h.goals);
  }
  return { renderYou };
}
