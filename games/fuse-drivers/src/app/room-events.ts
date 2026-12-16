import { partyResult } from "./party.js";
import type { RaceState } from "../game/sim/race.js";
import { presentTable } from "./presenter.js";
import { type FuseDriversCallbacks } from "./runtime.js";
import { roomFailure } from "fuse-ui/room-session";
import type { GameRoom } from "./driving-room.js";
import { party } from "./page-services.js";
import { render } from "./room-views.js";

export function createRoomEvents(game: GameRoom) {
  game.lobby.start.onclick = () =>
    game.network.runtime.command({ type: "action", action: "start" });

  let latest: Parameters<FuseDriversCallbacks["state"]>[0] | undefined;
  /** When the newest view arrived, so a frame between two views draws part way between them. */
  let viewAt = 0;
  /** The race of the view before `latest`, as the arena poses from it: only the latency probe reads it. */
  let shownBefore: RaceState | undefined;
  const callbacks: FuseDriversCallbacks = {
    state(frame, settings) {
      party?.tick(
        game.network.runtime,
        partyResult(game.network.runtime.confirmedFrame()),
      );
      game.access.viewer.host = game.network.runtime.managing;
      game.lobby.roomSettings = settings;
      // The input log can publish an older frame between two quick edits.
      // Keep the host's complete selection until that settings entry is applied.
      if (
        !game.access.viewer.host ||
        frame.phase !== "lobby" ||
        (game.lobby.requestedSettings &&
          game.lobby.requestedSettings.track === settings.track &&
          game.lobby.requestedSettings.races === settings.races &&
          game.lobby.requestedSettings.mode === settings.mode &&
          game.lobby.requestedSettings.display === settings.display)
      )
        game.lobby.requestedSettings = undefined;
      game.access.viewer.shared = settings.display;
      if (frame.race !== latest?.race) shownBefore = latest?.race;
      latest = frame;
      game.layout.main.dataset.tick = String(frame.tick);
      game.layout.main.dataset.race = frame.race?.phase ?? "";
      const slot = frame.drivers.find(
        (driver) => driver.id === game.access.viewer.me,
      )?.truck;
      game.layout.main.dataset.turn = String(
        frame.race?.trucks.find((truck) => truck.slot === slot)?.turnDir ?? 0,
      );
      viewAt = performance.now();
      render(game, presentTable(frame, game.access.viewer));
    },
    event() {
      /* Never render from events: a rollback rewrites outcomes without emitting them again. */
    },
    status(text) {
      const shown = roomFailure(text);
      game.messages.say(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      game.access.viewer.me = id;
      game.access.viewer.host = host;
    },
    kicked() {
      party?.error("You lost your seat in Fuse Drivers.");
    },
    ended() {
      if (party) return party.error("The Fuse Drivers room closed.");
      game.messages.say("Room ended", "error");
      game.pads.playScreen.destroy();
    },
  };
  return {
    get latest() {
      return latest;
    },
    callbacks,
    get viewAt() {
      return viewAt;
    },
    get shownBefore() {
      return shownBefore;
    },
  };
}
