import { createPlayScreen } from "fuse-ui";
import { button, createLiveResults, createResultsScreen, el } from "fuse-ui";
import { BTN } from "../engine/index.js";
import { teamColor } from "../render/palette.js";
import { PadSet, bindButton, bindStick } from "./controls.js";
import type { GameRoom } from "./game-room.js";
import { withFlags, endpoints } from "./page-services.js";
import { surface } from "./pad-surface.js";

export function createMatchControls(game: GameRoom) {
  // The arena: who is playing, the canvas and the result card on one 16:9 screen.
  const stage = el("section", "", "fb-stage"),
    sidesRow = el("div", "", "fb-sides"),
    sideNodes = [0, 1].map((slot) => {
      const node = el("span", "", "fb-side");
      node.style.setProperty("--c", teamColor(slot));
      return node;
    }),
    arenaName = el("small", "", "fb-arena-name"),
    screen = el("div", "", "fb-screen"),
    canvas = el("canvas", "", "fb-canvas"),
    note = el("p", "", "fb-note");
  sidesRow.append(sideNodes[0]!, arenaName, sideNodes[1]!);
  const rematch = () =>
      game.network.runtime.command({ type: "action", action: "rematch" }),
    toLobby = () =>
      game.network.runtime.command({ type: "action", action: "lobby" });
  // The result: the shared results screen over the arena.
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

  // One stick and one button, twice: small over a phone's own arena, and filling the phone for a shared screen.
  const pads = (className: string) => {
    const row = el("div", "", className),
      stick = el("div", "", "fb-stick"),
      knob = el("i", "", "fb-stick-knob"),
      jump = el("div", "JUMP", "fb-jump");
    stick.setAttribute("role", "application");
    stick.setAttribute("aria-label", "Stick: run, steer, and down to slide");
    jump.setAttribute("role", "button");
    jump.setAttribute("aria-label", "Jump");
    stick.append(knob);
    row.append(stick, jump);
    const set = new PadSet(game.page.controls);
    set.add(
      bindStick(surface(stick, knob), (bits) =>
        game.page.controls.hold(`${className}:stick`, bits),
      ),
    );
    set.add(
      bindButton(surface(jump), BTN, (bits) =>
        game.page.controls.hold(`${className}:jump`, bits),
      ),
    );
    return { row, set };
  };
  const { row: touch, set: touchPads } = pads("fb-touch"),
    controllerPads = pads("fb-controller-pads");
  stage.append(sidesRow, screen, note, touch);
  // A phone's live round is the whole screen; the 16:9 arena is drawn turned when the phone is upright.
  const playScreen = createPlayScreen({
    stage,
    wide: true,
    onChange: () => game.page.controls.clear(),
  });

  const controller = el("section", "", "fb-controller"),
    controllerHead = el("header", "", "fb-controller-head"),
    controllerName = el("b"),
    controllerState = el("span");
  controllerHead.append(controllerName, controllerState);
  const controllerResult = el("div", "", "fb-actions fb-controller-result"),
    controllerRematch = button("REMATCH", "fui-button-primary"),
    controllerLobby = button("LOBBY");
  controllerRematch.onclick = rematch;
  controllerLobby.onclick = toLobby;
  controllerResult.append(controllerLobby, controllerRematch);
  // A rider who is not the host is told who starts the next match, as on the arena's result card.
  const controllerWaiting = el("p", "", "fb-controller-waiting");
  controller.append(
    controllerHead,
    controllerResult,
    controllerWaiting,
    controllerPads.row,
  );
  return {
    stage,
    controller,
    results,
    canvas,
    playScreen,
    screen,
    sideNodes,
    arenaName,
    note,
    touch,
    touchPads,
    controllerPads,
    controllerName,
    controllerState,
    controllerResult,
    controllerWaiting,
    liveResults,
  };
}
