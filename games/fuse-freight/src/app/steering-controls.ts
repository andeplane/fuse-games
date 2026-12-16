import { createPlayScreen } from "fuse-ui";
import { el } from "fuse-ui";
import { LEFT, RIGHT } from "../engine/index.js";
import { HeldControls } from "./controls.js";
import type { GameRoom } from "./depot-room.js";
import { holdButton } from "./hold-button.js";

export function createSteeringControls(game: GameRoom) {
  // Touch buttons under or over the depot, and the phone controller for a shared screen.
  const controls = new HeldControls((bits) => game.network.runtime.input(bits));
  const touch = el("div", "", "ff-touch");
  touch.append(
    holdButton("◀", "ff-pad ff-pad-left", LEFT, controls),
    holdButton("▶", "ff-pad ff-pad-right", RIGHT, controls),
  );
  game.arena.stage.append(game.arena.screen, touch);
  // A phone's live match is the whole screen; the 16:9 depot is drawn turned when the phone is upright.
  const playScreen = createPlayScreen({
    stage: game.arena.stage,
    wide: true,
    onChange: () => controls.clear(),
  });
  return { controls, playScreen, touch };
}
