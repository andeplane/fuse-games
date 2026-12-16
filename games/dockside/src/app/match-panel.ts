import { createPlayScreen } from "fuse-ui";
import { createControls } from "./controls.js";
import { createArena, COLORS } from "./arena.js";
import { createRadar } from "./radar.js";
import { el } from "fuse-ui";
import type { GameRoom } from "./dockside-room.js";

export function createMatchPanel(game: GameRoom) {
  const table = el("section", "", "dockside-table"),
    stage = el("div", "", "dockside-stage"),
    hud = el("div", "", "dockside-hud"),
    identity = el("strong"),
    statusLine = el("span"),
    objective = el("span"),
    hint = el("p", "", "dockside-hint");
  hud.append(identity, statusLine, objective);
  hud.setAttribute("aria-label", "Pilot status");
  let playing = false;
  let controlsMatch = "";
  let farCamera = false;
  const controls = createControls(
    (bits) => game.network.runtime.input(bits),
    () => playing && !game.menu.element.isOpen(),
    () => {
      farCamera = !farCamera;
    },
  );
  const controllerMap = el("div", "", "dockside-controller-map");
  const controllerRadar = createRadar(controllerMap, COLORS);
  controllerMap.hidden = true;
  controls.pad.hidden = true;
  stage.append(controls.pad);
  table.append(
    hud,
    stage,
    controllerMap,
    game.menu.roundControls.element,
    hint,
  );
  const playScreen = createPlayScreen({
    stage: table,
    onChange: controls.release,
  });
  let arena: ReturnType<typeof createArena> | undefined;
  return {
    controls,
    element: table,
    get playing() {
      return playing;
    },
    set playing(value: typeof playing) {
      playing = value;
    },
    get controlsMatch() {
      return controlsMatch;
    },
    set controlsMatch(value: typeof controlsMatch) {
      controlsMatch = value;
    },
    playScreen,
    stage,
    controllerMap,
    controllerRadar,
    get arena() {
      return arena;
    },
    set arena(value: typeof arena) {
      arena = value;
    },
    get farCamera() {
      return farCamera;
    },
    set farCamera(value: typeof farCamera) {
      farCamera = value;
    },
    identity,
    statusLine,
    objective,
    hint,
  };
}
