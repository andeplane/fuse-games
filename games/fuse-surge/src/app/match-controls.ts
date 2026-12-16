import {
  createLiveResults,
  createPlayScreen,
  createResultsScreen,
} from "fuse-ui";
import { button, el } from "fuse-ui";
import { DUCK, JUMP } from "../engine/index.js";
import { PadSet, bindButton } from "./controls.js";
import type { GameRoom } from "./game-room.js";
import { withFlags, endpoints } from "./page-services.js";
import { surface } from "./pad-surface.js";

export function createMatchControls(game: GameRoom) {
  // The deck: the canvas and a line for a device that is not playing.
  const stage = el("section", "", "fs-stage"),
    screen = el("div", "", "fs-screen"),
    canvas = el("div", "", "fs-canvas"),
    note = el("p", "", "fs-note");
  // The result: the shared results screen over the deck.
  const rematch = () =>
      game.network.runtime.command({ type: "action", action: "rematch" }),
    toLobby = () =>
      game.network.runtime.command({ type: "action", action: "lobby" });
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: () => {
      game.network.runtime.stop();
      location.href = withFlags(endpoints.appUrl());
    },
    backText: "Leave",
    onAction: (id) => (id === "rematch" ? rematch() : toLobby()),
  });
  const liveResults = createLiveResults(results);
  screen.append(canvas, game.page.roundControls.element);

  // A duck button and a jump button, twice: under a phone's own deck, and filling the phone for a shared screen.
  const pads = (className: string) => {
    const row = el("div", "", className),
      duck = el("div", "DUCK", "fs-duck"),
      jump = el("div", "JUMP", "fs-jump");
    duck.setAttribute("role", "button");
    duck.setAttribute("aria-label", "Duck");
    jump.setAttribute("role", "button");
    jump.setAttribute("aria-label", "Jump");
    row.append(duck, jump);
    const set = new PadSet(game.page.controls);
    set.add(
      bindButton(surface(duck), DUCK, (bits) =>
        game.page.controls.hold(`${className}:duck`, bits),
      ),
    );
    set.add(
      bindButton(surface(jump), JUMP, (bits) =>
        game.page.controls.hold(`${className}:jump`, bits),
      ),
    );
    return { row, set };
  };
  const { row: touch, set: touchPads } = pads("fs-touch"),
    controllerPads = pads("fs-controller-pads");
  game.page.letGoAll = () => {
    touchPads.release();
    controllerPads.set.release();
    game.page.controls.clear();
  };
  stage.append(screen, note, touch);
  // A phone's live round is the whole screen; the 16:9 deck is drawn turned when the phone is upright.
  const playScreen = createPlayScreen({
    stage,
    wide: true,
    onChange: () => game.page.letGoAll(),
  });

  const controller = el("section", "", "fs-controller"),
    controllerHead = el("header", "", "fs-controller-head"),
    controllerName = el("b"),
    controllerState = el("span");
  controllerHead.append(controllerName, controllerState);
  const controllerResult = el("div", "", "fs-actions fs-controller-result"),
    controllerRematch = button("REMATCH", "fui-button-primary"),
    controllerLobby = button("LOBBY");
  controllerRematch.onclick = rematch;
  controllerLobby.onclick = toLobby;
  controllerResult.append(controllerLobby, controllerRematch);
  controller.append(controllerHead, controllerResult, controllerPads.row);
  return {
    stage,
    controller,
    results,
    canvas,
    playScreen,
    screen,
    note,
    touch,
    touchPads,
    controllerPads,
    controllerName,
    controllerState,
    controllerResult,
    liveResults,
  };
}
