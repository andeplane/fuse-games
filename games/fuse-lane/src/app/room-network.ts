import { setPhoneGamePlaying } from "fuse-ui/embedded";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { PeerTransport, installRoomLifecycle } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { FuseLaneRuntime } from "./runtime.js";
import type { GameRoom } from "./online-session.js";
import { social, endpoints, GAME } from "./page-services.js";

export function createRoomNetwork(game: GameRoom) {
  const runtime = new FuseLaneRuntime(
    game.access.code,
    game.settings.current,
    game.events.callbacks,
    {
      transport: (events) =>
        social.transport(
          game.access.code,
          game.access.session.token,
          events,
          (events) =>
            new PeerTransport(
              game.access.code,
              game.access.session.token,
              events,
              {
                apiUrl: endpoints.apiUrl,
                gameId: GAME,
                maxFastBytes: MAX_PACKET_BYTES,
              },
            ),
        ),
      displayOnly: game.access.display,
    },
  );
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      setPhoneGamePlaying(document, false);
      game.stage.gameMenu.dispose();
      game.stage.screen.destroy();
    },
    reload: () => location.reload(),
  });
  document.addEventListener("keydown", (event) => {
    if (game.stage.gameMenu.isOpen() || playtestInputBlocked(document)) return;
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLButtonElement ||
      event.repeat
    )
      return;
    game.stage.screen.keydown(event);
  });
  return { runtime };
}
