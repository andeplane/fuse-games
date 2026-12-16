import { type View } from "../online/game.js";
import { seatColor } from "../render/palette.js";
import { type Model } from "./presenter.js";
import type { GameRoom } from "./depot-room.js";
import { party, setText } from "./page-services.js";

export function createRoomScreens(game: GameRoom) {
  function showRoomScreen(next: Model, view: View) {
    game.layout.ownSeat = next.lobby.members.find((member) => member.you);
    game.layout.connecting.hidden = true;
    game.layout.main.dataset.screen = next.screen;
    game.layout.main.dataset.stage = view.stage;
    game.lobby.element.hidden = next.screen !== "lobby";
    game.settings.lobbyRules.hidden =
      next.screen !== "lobby" || game.access.display;
    game.arena.stage.hidden = next.screen !== "play";
    // The match fills a phone from its first countdown to its last round; the results and the lobby are tapped.
    game.input.playScreen.update(
      next.screen === "play" &&
        !game.access.display &&
        !next.result &&
        (view.stage === "running" || view.stage === "between"),
    );
    game.phone.controller.hidden = next.screen !== "controller";
    game.lobby.nameEntry.form.hidden = !!party || !next.askName;
  }

  function showLobbySettings(next: Model, view: View) {
    // Lobby.
    game.lobby.roster.update(
      next.lobby.members.map((member) => ({
        id: member.id,
        removableBot: next.lobby.removable.includes(member.id),
        slot: member.slot,
        // Alone with the bots there is nobody to tell apart from: the seat reads "You", not "You (you)".
        name:
          member.you && !game.access.solo
            ? `${member.name} (you)`
            : member.name,
        color: seatColor(member.slot),
        status: member.bot
          ? "AI DRIVER"
          : member.connected
            ? `P${member.slot + 1} ✓`
            : "OFFLINE",
      })),
    );
    game.lobby.bayState = [0, 1, 2, 3, 4].map((slot) => {
      const member = next.lobby.members.find((m) => m.slot === slot);
      return { slot, taken: !!member, you: member?.you ?? false };
    });
    game.lobby.addBot.hidden = !next.lobby.canAddBot;
    game.lobby.start.hidden = !next.lobby.showStart;
    game.lobby.start.disabled = !next.lobby.canStart;
    setText(game.lobby.lobbyNote, next.lobby.note);
    game.lobby.lobbyNote.hidden = !next.lobby.note;
    game.lobby.sharedTv.update(
      view.settings.display,
      game.access.viewer.host && !game.access.display && !game.access.solo,
    );
    game.settings.showWins(view.settings.wins, next.lobby.editable);
    game.settings.showSeconds(view.settings.seconds, next.lobby.editable);
  }
  return { showRoomScreen, showLobbySettings };
}
