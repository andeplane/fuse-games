import { createRoomScreens } from "./room-screens.js";
import { createTrainHud } from "./train-hud.js";
import * as panels from "./controller-hud.js";
import { type View } from "../online/game.js";
import { type Model } from "./presenter.js";
import type { GameRoom } from "./depot-room.js";
import { party, setText } from "./page-services.js";

export function createRoomRenderer(game: GameRoom) {
  const screens = createRoomScreens(game);
  const hud = createTrainHud(game);

  function render(next: Model, view: View) {
    if (game.layout.over) return;
    game.camera.model = next;
    if (party && (view.stage !== "running" || view.round !== 1)) {
      game.arena.stage.hidden = game.phone.controller.hidden = true;
      game.input.playScreen.update(false);
      game.layout.connecting.hidden = false;
      setText(
        game.layout.connecting,
        view.stage === "lobby" ? "Joining the Cup…" : "Confirming the round…",
      );
      return;
    }
    screens.showRoomScreen(next, view);
    screens.showLobbySettings(next, view);
    hud.syncControlsGuide(next, view);
    hud.showTrainHud(next, view);
    hud.showScoreboard(next);
    panels.showSteeringControls(game, next, view);
    panels.showPhoneController(game, next);
    panels.showRoundResults(game, next);
  }
  return { render };
}
