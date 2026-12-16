import { showSeatActions } from "./seat-actions.js";
import { el } from "fuse-ui";
import { winIcons } from "./art.js";
import { countdownCard, deviceFor } from "./briefing.js";
import { lobbyTips, tipIndex } from "./tips.js";
import { type Device } from "./guide.js";

import { seatTitle, type PageModel } from "./presenter.js";

import type { GameRoom } from "./room.js";
import { party, ART_URL } from "./page-services.js";
import { sheets } from "./icon-sheets.js";

function showRoomScreen(game: GameRoom, next: PageModel) {
  game.layout.main.dataset.layout = next.layout;
  game.layout.main.dataset.screen = next.screen;
  game.lobby.element.hidden = !!party || next.screen !== "lobby";
  game.arena.element.hidden = next.screen !== "arena";
  // The form is the slots' Join: a device without a seat joins through it, and one that holds a seat uses the same
  // action to move to another open slot while the room waits in the lobby.
  game.admission.nameEntry.form.hidden =
    !!party ||
    !(
      next.askName ||
      (next.screen === "lobby" && (next.seated || next.watching))
    );
  game.admission.nameEntry.submit.hidden = !next.canJoin;
}

function showLobbySettings(game: GameRoom, next: PageModel) {
  const editable = next.lobby.settings.editable;
  game.lobby.settingsBox.hidden = !editable;
  game.lobby.settingsLine.hidden = editable;
  game.lobby.settingsLine.textContent = next.lobby.settings.summary;
  for (const { group, value } of game.lobby.groups)
    for (const input of group.inputs)
      input.checked = input.value === value(game.lobby.settings);
  if (
    game.lobby.tvWish &&
    (game.lobby.settings.display === game.lobby.tvWish.display ||
      performance.now() > game.lobby.tvWish.until)
  )
    game.lobby.tvWish = undefined;
  if (
    !game.lobby.tvWish &&
    game.lobby.sharedTvBox.checked !== game.lobby.settings.display
  )
    game.lobby.sharedTvBox.checked = game.lobby.settings.display;
  game.lobby.start.hidden = !next.lobby.showStart;
  game.lobby.start.disabled = !next.lobby.canStart;
  game.lobby.lobbyNote.textContent = next.lobby.note;
  game.lobby.tvOption.hidden = !(editable && next.host && !game.access.solo);
  game.lobby.tvLink.hidden = !game.lobby.settings.display;
}

function showArenaScore(game: GameRoom, next: PageModel) {
  // Arena.
  game.arena.scoreLine.textContent = next.arena.line;
  game.arena.banner.hidden = !next.arena.banner;
  game.arena.banner.dataset.team =
    next.arena.banner?.team === undefined ? "" : String(next.arena.banner.team);
  game.arena.bannerTitle.textContent = next.arena.banner?.title ?? "";
  game.arena.bannerDetail.textContent = next.arena.banner?.detail ?? "";
  game.arena.seatLine.textContent =
    next.arena.localSlot >= 0
      ? `You are the ${seatTitle(next.arena.localSlot)}`
      : next.screen === "arena"
        ? "Watching"
        : "";
}

function showCountdownCard(game: GameRoom, next: PageModel, device: Device) {
  const countdown = next.arena.countdown,
    mySlot = next.seated ? next.arena.localSlot : -1,
    shown = countdown
      ? countdownCard(countdown, mySlot, device, countdown.map)
      : undefined;
  // The countdown is heard as well as seen: one beep on each of 3, 2, 1, and a GO as the card leaves.
  const beat = shown && /^\d+$/.test(shown.title) ? shown.title : "";
  if (beat !== game.match.countBeat) {
    if (beat)
      game.layout.driver.cue({ name: "countdown", volume: 0.7, pan: 0 });
    else if (game.match.countBeat)
      game.layout.driver.cue({ name: "go", volume: 0.9, pan: 0 });
    game.match.countBeat = beat;
  }
  // The card counts down; the banner is for the pause after a game.
  if (shown) {
    game.arena.banner.hidden = true;
    game.menu.briefCard.show(
      shown,
      winIcons(sheets, ART_URL, shown.team ?? -1, 40),
      String(Object.keys(sheets).length),
    );
  } else game.menu.briefCard.hide();
}

function showLobbyTips(game: GameRoom, next: PageModel, device: Device) {
  // Lobby tips.
  if (next.screen !== "lobby") game.sound.lobbySince = performance.now();
  else {
    const tips = lobbyTips(device),
      index = tipIndex(performance.now() - game.sound.lobbySince, tips.length),
      tip = tips[index]!,
      key = `${index}:${device}`;
    if (game.sound.tipShown !== key) {
      game.sound.tipShown = key;
      game.menu.tipTitle.textContent = `TIP · ${tip.title}`;
      game.menu.tipHints.replaceChildren(
        ...tip.hints.flatMap((hint) => [
          el("dt", hint.keys),
          el("dd", hint.action),
        ]),
      );
      game.menu.tipHints.hidden = tip.hints.length === 0;
      game.menu.tipText.textContent = tip.text;
      game.menu.tipText.hidden = !tip.text;
    }
  }
}

function showTouchControls(game: GameRoom, next: PageModel) {
  game.arena.touchRow.hidden = !(
    next.seated &&
    next.arena.localSlot >= 0 &&
    !next.result &&
    (game.access.coarse || next.layout === "controller")
  );
  game.layout.playScreen.update(
    next.screen === "arena" &&
      next.layout === "arena" &&
      !game.access.display &&
      !next.result,
  );
}

export function render(game: GameRoom, next: PageModel) {
  const first = game.match.model?.screen !== next.screen;
  game.match.model = next;
  showRoomScreen(game, next);
  showSeatActions(game, next);
  showLobbySettings(game, next);
  showArenaScore(game, next);
  // The controls card: shown while a game is about to start, for the role and the device this page plays with.
  const device: Device = deviceFor({
    last: game.input.controls.lastUsed(),
    pad: game.input.padConnected(),
    coarse: game.access.coarse,
    controller: next.layout === "controller",
  });
  showCountdownCard(game, next, device);
  showLobbyTips(game, next, device);
  showTouchControls(game, next);
  game.arena.showMatchResults(next);
  // START keeps the focus when the game begins; Space must flap, not press it again.
  if (first && next.screen === "arena") {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    game.layout.main.focus({ preventScroll: true });
  }
}
