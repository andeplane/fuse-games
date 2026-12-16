import { button, el } from "fuse-ui";
import { LEFT, RIGHT } from "../engine/index.js";
import type { GameRoom } from "./depot-room.js";
import { holdButton } from "./hold-button.js";

export function createPhoneController(game: GameRoom) {
  const controller = el("section", "", "ff-controller"),
    controllerHead = el("header", "", "ff-controller-head"),
    controllerName = el("b"),
    controllerState = el("span"),
    controllerBody = el("div", "", "ff-controller-body");
  const controllerIcon = el("span", "", "ff-controller-icon");
  controllerHead.append(controllerIcon, controllerName, controllerState);
  controllerBody.append(
    holdButton(
      "◀ LEFT",
      "ff-pad ff-pad-left ff-pad-big",
      LEFT,
      game.input.controls,
    ),
    holdButton(
      "RIGHT ▶",
      "ff-pad ff-pad-right ff-pad-big",
      RIGHT,
      game.input.controls,
    ),
  );
  const controllerResult = el("section", "", "ff-controller-result"),
    controllerResultTitle = el("h2"),
    controllerResultWaiting = el("p"),
    controllerResultActions = el("div", "", "ff-lobby-actions"),
    controllerRematch = button("REMATCH", "fui-button-primary"),
    controllerLobby = button("LOBBY");
  controllerRematch.onclick = () =>
    game.network.runtime.command({ type: "action", action: "rematch" });
  controllerLobby.onclick = () =>
    game.network.runtime.command({ type: "action", action: "lobby" });
  controllerResultActions.append(controllerLobby, controllerRematch);
  controllerResult.append(
    el("small", "MATCH OVER"),
    controllerResultTitle,
    controllerResultWaiting,
    controllerResultActions,
  );
  controllerResult.hidden = true;
  controller.append(controllerHead, controllerResult, controllerBody);
  return {
    controller,
    controllerIcon,
    controllerName,
    controllerState,
    controllerResult,
    controllerBody,
    controllerResultTitle,
    controllerResultWaiting,
    controllerResultActions,
  };
}
