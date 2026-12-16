import { el } from "fuse-ui";
import { type TableModel } from "./presenter.js";
import { resultBar, resultReport } from "./result-report.js";
import { social, COLORS } from "./page.js";
import type { RoomUI, TableRoom } from "./room-ui.js";

function showRoomScreen(ui: RoomUI, display: boolean, model: TableModel) {
  const { lobby, nameEntry, table, playScreen, main } = ui;

  main.dataset.layout = model.layout;
  main.dataset.screen = model.screen;
  lobby.hidden = model.screen !== "lobby";
  table.hidden = model.screen !== "table";
  playScreen.update(
    model.screen === "table" &&
      model.controls.visible &&
      !model.result &&
      !display,
  );
  nameEntry.form.hidden = !model.askName;
}

function showLobbyRoster(
  ui: RoomUI,
  room: TableRoom,
  model: TableModel,
  managerId: string,
) {
  const { roster, addBot, start, lobbyNote, sharedTv } = ui;
  const { viewer, display, solo } = room;
  // Lobby.
  roster.update(
    model.lobby.members.map((member) => ({
      ...member,
      removableBot: model.lobby.removable.includes(member.id),
      host: member.id === managerId,
      color: COLORS[(member.slot ?? 0) % COLORS.length]!,
    })),
  );
  addBot.hidden = !model.lobby.canAddBot;
  start.hidden = !model.lobby.showStart;
  start.disabled = !model.lobby.canStart;
  lobbyNote.textContent = model.lobby.note;
  lobbyNote.hidden = !model.lobby.note;
  sharedTv.update(
    viewer.shared,
    viewer.host && !display && !solo && model.screen === "lobby",
  );
}

function showTablePlayers(ui: RoomUI, model: TableModel) {
  const { roundLine, headline, detail, board, cards } = ui;

  // Table.
  roundLine.textContent = model.round;
  headline.textContent = model.headline;
  detail.textContent = model.detail;
  for (const [id, card] of cards)
    if (!model.players.some((player) => player.id === id)) {
      card.root!.remove();
      cards.delete(id);
    }
  model.players.forEach((player, index) => {
    let card = cards.get(player.id);
    if (!card) {
      const root = el("article", "", "dice-player");
      card = {
        root,
        name: el("strong", "", "dice-player-name"),
        score: el("b", "", "dice-player-score"),
        wins: el("span", "", "dice-player-wins"),
        bar: el("i", "", "dice-player-bar"),
      };
      const meter = el("span", "", "dice-player-meter");
      meter.append(card.bar!);
      root.append(card.name!, card.wins!, card.score!, meter);
      cards.set(player.id, card);
      board.append(root);
    }
    const root = card.root!;
    root.style.setProperty("--rider-color", COLORS[index % COLORS.length]!);
    root.style.order = String(index);
    root.classList.toggle("current", player.current);
    root.classList.toggle("you", player.you);
    root.classList.toggle("away", player.away);
    root.classList.toggle("winner", player.winner);
    card.name!.textContent = player.you ? `${player.name} (you)` : player.name;
    card.score!.textContent = String(player.score);
    card.wins!.textContent = player.wins;
    card.wins!.setAttribute("aria-label", `${player.roundWins} round wins`);
    card.bar!.style.width = `${Math.round(player.progress * 100)}%`;
  });
}

function showRollState(ui: RoomUI, model: TableModel) {
  const {
    die,
    totalValue,
    timer,
    timerFill,
    timerText,
    pad,
    rollButton,
    holdButton,
  } = ui;

  die.render(model.die);
  totalValue.textContent = String(model.turnTotal);
  timerFill.style.width = `${(model.timer * 100).toFixed(1)}%`;
  timer.classList.toggle("low", model.timer > 0 && model.timer < 0.3);
  timerText.textContent = model.seconds ? `${model.seconds}s` : "";
  pad.element.hidden = !model.controls.visible;
  rollButton.disabled = !model.controls.roll;
  holdButton.disabled = !model.controls.hold;
}

function showRoundResults(ui: RoomUI, model: TableModel) {
  const { liveResults } = ui;

  // Result.
  const result = model.result;
  liveResults.render(result, {
    friends: social.friends,
    report: (result, friend) =>
      resultReport(result, {
        color: (slot) => COLORS[slot % COLORS.length]!,
        friend,
      }),
    bar: resultBar,
  });
}

export function render(
  room: TableRoom,
  ui: RoomUI,
  model: TableModel,
  managerId: string,
) {
  showRoomScreen(ui, room.display, model);
  showLobbyRoster(ui, room, model, managerId);
  showTablePlayers(ui, model);
  showRollState(ui, model);
  showRoundResults(ui, model);
}
