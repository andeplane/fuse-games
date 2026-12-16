import {
  button,
  createDialog,
  createLiveResults,
  createResultsScreen,
  el,
} from "fuse-ui";
import { createPitShop } from "./pit-shop.js";
import { type FuseDriversCallbacks } from "./runtime.js";
import type { GameRoom } from "./driving-room.js";
import { gameLink } from "./page-services.js";

export function createRacePanels(game: GameRoom) {
  const canvas = document.createElement("canvas");
  canvas.className = "fd-arena";
  const hud = el("p", "", "fd-hud");
  // The result: the shared results screen over the page, on a phone controller and the TV too.
  let shopView: Parameters<FuseDriversCallbacks["state"]>[0] | undefined;
  const shop = createPitShop(
    document,
    (kind) => !!shopView && game.network.runtime.buyUpgrade(kind, shopView),
  );
  const lobbyShopButton = button("Speed shop", "fui-button");
  const lobbyShop = createDialog({ title: "Speed shop", document });
  lobbyShopButton.onclick = () => {
    if (shopView?.phase === "lobby")
      lobbyShop.show({ title: "Speed shop", content: [shop.element] });
  };
  const results = createResultsScreen({
    document,
    // The screen covers the page's header: whoever is not the host still has a way out of the room.
    onBack: () => {
      game.network.runtime.stop();
      location.href = gameLink();
    },
    backText: "Leave",
    onAction: (id) => {
      if (id === "shop") shop.focus();
      else if (id === "rematch" || id === "lobby")
        game.network.runtime.command({ type: "action", action: id });
    },
  });
  const liveResults = createLiveResults(results, { focusPrimary: false });
  const race = el("section", "", "fd-race");
  race.classList.toggle("fd-display", game.access.display);
  const arenaBox = el("div", "", "fd-arena-box");
  arenaBox.append(canvas);
  race.append(arenaBox, hud);
  return {
    element: race,
    results,
    lobbyShop,
    lobbyShopButton,
    canvas,
    arenaBox,
    hud,
    get shopView() {
      return shopView;
    },
    set shopView(value: typeof shopView) {
      shopView = value;
    },
    shop,
    liveResults,
  };
}
