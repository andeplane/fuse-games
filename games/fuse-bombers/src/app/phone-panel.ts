import { button, el } from "fuse-ui";
import type { Model } from "./presenter.js";
import type { RoomSession } from "./room-session.js";

function panelState({
  state,
  loaded,
}: NonNullable<Model["controller"]>): string {
  return state === "out"
    ? ""
    : `${state === "ghost" ? "GHOST · BOMB" : "LAUNCHER"} ${loaded ? "LOADED" : "RELOADING"}`;
}
export function createPhonePanel({
  touch,
  party,
  runtime,
}: Pick<RoomSession, "touch" | "party" | "runtime">) {
  // A phone's controller for the shared TV: who it flies, hull and launcher, the round's word; the pads are the input
  // layer's, laid out big (`controllerPadLayout`).
  const pad = el("section", "", "fb-pad"),
    padName = el("b"),
    padTag = el("small"),
    padWins = el("span"),
    padHull = el("i"),
    padReload = el("i"),
    padState = el("p", "", "fb-pad-state"),
    padLine = el("p", "", "fb-pad-line"),
    padActions = el("div", "", "fb-pad-actions"),
    rematch = button("REMATCH", "fui-button-primary"),
    toLobby = button("BACK TO LOBBY"),
    head = el("header"),
    meters = el("div", "", "fb-pad-meters");
  rematch.onclick = () =>
    runtime().command({ type: "action", action: "rematch" });
  toLobby.onclick = () =>
    runtime().command({ type: "action", action: "lobby" });
  head.append(padName, padTag, padWins);
  meters.append(el("span", "HULL"), padHull, el("span", "LAUNCHER"), padReload);
  padActions.append(rematch, toLobby);
  pad.append(head, meters, padState, padLine, padActions);
  if (!touch) pad.append(el("p", "WASD OR ARROW KEYS TO FLY · SPACE TO FIRE"));
  pad.hidden = true;

  let shownPanel = "";
  const update = (controller: Model["controller"]) => {
    // A frame comes every tick: write the panel only when something in it changed.
    const panel = JSON.stringify(controller);
    if (controller && panel !== shownPanel) {
      shownPanel = panel;
      const { state } = controller;
      pad.style.setProperty("--c", controller.color);
      pad.dataset.state = state;
      padName.textContent = controller.name;
      padTag.textContent = controller.tag;
      padWins.textContent = `WINS ${controller.wins}`;
      padHull.style.setProperty("--v", `${controller.hp * 100}%`);
      padReload.style.setProperty("--v", `${controller.reload * 100}%`);
      padState.textContent = panelState(controller);
      padLine.textContent = controller.line;
      padActions.hidden = !!party || !controller.actions;
    }
  };
  return { pad, update };
}
