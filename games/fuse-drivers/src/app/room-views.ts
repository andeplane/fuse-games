import { button } from "fuse-ui";
import { isBotId } from "../game/index.js";
import { type TableModel } from "./presenter.js";
import { resultBar, resultReport } from "./result-report.js";
import type { GameRoom } from "./driving-room.js";
import { party, social, truckColor } from "./page-services.js";
import { battleGuide, drivingGuide } from "./driving-guide.js";

function showRoomScreen(game: GameRoom, model: TableModel) {
  game.layout.joining.hidden = true;
  game.layout.ownSeat = model.lobby.own;
  game.lobby.element.hidden = model.screen !== "lobby";
  game.race.element.hidden = model.screen === "lobby";
  game.lobby.nameEntry.form.hidden = !!party || !model.askName;
  game.race.canvas.hidden =
    game.access.viewer.shared && !game.access.display && !game.access.solo;
  game.race.arenaBox.hidden = game.race.canvas.hidden;
}

function showLobbySettings(game: GameRoom, model: TableModel) {
  game.lobby.roster.update(model.lobby.members);
  game.lobby.addAI.hidden =
    !game.access.viewer.host ||
    game.access.display ||
    model.lobby.members.length >= 5;
  if (model.screen === "lobby") {
    game.lobby.raceOptions.update(
      game.lobby.requestedSettings ?? game.lobby.roomSettings,
      game.access.viewer.host && !game.access.display,
    );
    for (const [id, row] of game.lobby.roster.entries()) {
      if (!isBotId(id)) continue;
      const existing = row.querySelector<HTMLButtonElement>(".fd-remove-ai");
      if (!game.access.viewer.host || game.access.display) existing?.remove();
      else if (!existing) {
        const remove = button("Remove", "fd-remove-ai");
        remove.setAttribute(
          "aria-label",
          `Remove ${model.lobby.members.find((m) => m.id === id)?.name ?? "AI"}`,
        );
        remove.onclick = () =>
          game.network.runtime.command({ type: "bot", action: "remove", id });
        row.append(remove);
      }
    }
  }
  game.lobby.start.hidden = !model.lobby.showStart;
  game.lobby.start.disabled = !model.lobby.canStart;
  if (game.lobby.lobbyNote.textContent !== model.lobby.note)
    game.lobby.lobbyNote.textContent = model.lobby.note;
  game.lobby.lobbyNote.hidden = !model.lobby.note;
  game.layout.main.dataset.screen = model.screen;
  game.lobby.sharedTv.update(
    game.lobby.requestedSettings?.display ?? game.access.viewer.shared,
    game.access.viewer.host &&
      !game.access.display &&
      !game.access.solo &&
      model.screen === "lobby",
  );
}

function showRaceHud(game: GameRoom, model: TableModel) {
  if (model.race) {
    const mine = model.race.drivers.find((driver) => driver.you);
    const lap = `LAP ${model.race.lap}/${model.race.laps}`;
    const identity =
      mine && game.race.canvas.hidden && model.race.countdown > 0
        ? `YOU · TRUCK ${mine.truck + 1}   `
        : "";
    game.race.hud.textContent = mine
      ? `${identity}${lap}   POS ${mine.place}/${model.race.drivers.length}   NITRO ${mine.nitros}`
      : lap;
    const battle = game.events.latest?.race?.battle;
    const held = mine && battle?.slots[mine.truck]?.held;
    game.pads.pad.buttons[4].hidden = !battle;
    game.pads.pad.buttons[4].disabled = !held;
    if (mine && battle)
      game.race.hud.textContent +=
        "   ITEM " + (held?.toUpperCase() ?? "EMPTY");
  }
}

function showGarageResults(
  game: GameRoom,
  model: TableModel,
  result: TableModel["results"],
) {
  const seat =
    (result || model.screen === "lobby") && !game.access.display
      ? game.events.latest?.drivers.find(
          (driver) =>
            driver.id === game.access.viewer.me &&
            driver.connected &&
            !driver.bot &&
            (model.screen === "lobby" || driver.truck >= 0),
        )
      : undefined;
  game.race.shopView =
    seat &&
    !game.events.latest?.seriesComplete &&
    game.events.latest?.garage[seat.id]
      ? game.events.latest
      : undefined;
  const wallet = game.race.shopView?.garage[game.access.viewer.me];
  game.race.lobbyShopButton.hidden = model.screen !== "lobby" || !wallet;
  if (game.race.lobbyShopButton.hidden && game.race.lobbyShop.dialog.open)
    game.race.lobbyShop.dialog.close();
  if (wallet) game.race.shop.update(wallet);
  // Keep focus on the arena: a held Space is driving input.
  game.race.liveResults.render(result, {
    friends: social.friends,
    revision: !!wallet,
    report: (result, friend) =>
      resultReport(result, {
        color: truckColor,
        shop: wallet ? game.race.shop.element : undefined,
        friend,
      }),
    bar: (result) => resultBar(result, !!wallet),
  });
}

function showDrivingControls(
  game: GameRoom,
  model: TableModel,
  result: TableModel["results"],
) {
  // A phone that is only a controller has no room for the arena.
  const driving =
    model.screen === "race" && !!model.lobby.own && !game.access.display;
  game.pads.pad.element.hidden = !driving || !game.pads.touchDevice.matches;
  game.pads.playScreen.update(driving && !game.race.canvas.hidden && !result);
  const guideParent =
    !game.race.canvas.hidden &&
    !game.access.display &&
    !game.pads.touchDevice.matches
      ? game.race.arenaBox
      : game.race.element;
  if (game.pads.roundControls.element.parentElement !== guideParent)
    guideParent.append(game.pads.roundControls.element);
}

function showDrivingGuide(game: GameRoom, model: TableModel) {
  game.pads.gameMenu.update({
    canLobby:
      !party &&
      game.access.viewer.host &&
      !game.access.display &&
      model.screen !== "lobby",
    canLeave: !party,
    controls: game.events.latest?.race?.battle
      ? battleGuide.controls
      : drivingGuide.controls,
    touchControls: game.events.latest?.race?.battle
      ? battleGuide.touchControls
      : drivingGuide.touchControls,
    touch: game.pads.touchDevice.matches,
    spectator: !model.lobby.own,
    display: game.access.display,
  });
  game.pads.roundControls.update({
    round: game.events.latest?.matchId ?? "",
    visible:
      model.screen === "race" &&
      game.events.latest?.race?.phase === "countdown",
    controls: game.events.latest?.race?.battle
      ? battleGuide.controls
      : drivingGuide.controls,
    touchControls: game.events.latest?.race?.battle
      ? battleGuide.touchControls
      : drivingGuide.touchControls,
    touch: game.pads.touchDevice.matches,
    spectator: !model.lobby.own,
    display: game.access.display,
  });
}

export function render(game: GameRoom, model: TableModel) {
  if (party && model.screen !== "race") {
    game.race.element.hidden = true;
    game.pads.playScreen.update(false);
    game.layout.joining.hidden = false;
    game.layout.joining.textContent =
      model.screen === "lobby" ? "Joining the Cup…" : "Confirming the race…";
    return;
  }
  showRoomScreen(game, model);
  showLobbySettings(game, model);
  showRaceHud(game, model);
  const result = model.results;
  showGarageResults(game, model, result);
  showDrivingControls(game, model, result);
  showDrivingGuide(game, model);
}
