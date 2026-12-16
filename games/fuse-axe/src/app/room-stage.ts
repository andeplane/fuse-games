import { button, createLiveResults, createResultsScreen, el } from "fuse-ui";
import { HEROES, TEXT, type Card } from "./presenter.js";
import { setText } from "./page-services.js";
import type { RoomPage } from "./room-page.js";

function showTally(tally: HTMLElement, entries: Card["rows"]) {
  const rows = JSON.stringify(entries);
  if (tally.dataset.rows === rows) return;
  tally.dataset.rows = rows;
  const head = el("tr");
  for (const label of TEXT.tallyHead) head.append(el("th", label));
  tally.replaceChildren(
    head,
    ...entries.map((row) => {
      const line = el("tr"),
        who = el("td");
      line.style.setProperty("--c", row.color);
      who.append(el("b", row.tag), el("span", row.name));
      line.append(
        who,
        el("td", HEROES[row.hero].name),
        el("td", String(row.damage)),
        el("td", String(row.knockdowns)),
      );
      return line;
    }),
  );
}
export function createStage(page: RoomPage) {
  // The game: the native frame, scaled by whole numbers and letterboxed; its HUD names the party.
  const stage = el("section", "", "fa-stage"),
    screen = el("div", "", "fa-screen"),
    canvas = el("canvas", "", "fa-canvas"),
    note = el("p", "", "fa-note");
  // The stage flow's card over the game: a cleared stage's tally, camp's caption, the continue countdown.
  const card = el("div", "", "fa-card"),
    cardTitle = el("h2", "", "fa-card-title"),
    cardLine = el("p", "", "fa-card-line"),
    cardClock = el("strong", "", "fa-card-clock"),
    cardHint = el("p", "", "fa-card-hint"),
    tally = el("table", "", "fa-tally"),
    actions = el("div", "", "fa-card-actions"),
    continueButton = button(
      TEXT.continueButton,
      "fui-button-primary fa-continue",
    );
  actions.append(continueButton);
  card.append(cardTitle, cardLine, cardHint, cardClock, tally, actions);
  card.hidden = true;
  continueButton.onclick = () => page.runtime.continueRun();
  // The run's end: the shared results screen over the page, on a phone's controller and the shared screen too.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: () => page.leaveRoom(),
    backText: "Leave",
    onAction: (id) =>
      page.runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);
  // The HUD draws the party in pixels; the canvas says it in words.
  canvas.setAttribute("role", "img");
  const showCard = (shown: Card | null) => {
    card.hidden = !shown;
    if (!shown) return;
    card.dataset.kind = shown.kind;
    setText(cardTitle, shown.title);
    setText(cardLine, shown.line);
    setText(cardHint, shown.hint);
    setText(cardClock, String(shown.seconds));
    actions.hidden = !shown.canContinue;
    tally.hidden = !shown.rows.length;
    showTally(tally, shown.rows);
  };

  return { stage, screen, canvas, note, card, results, liveResults, showCard };
}
