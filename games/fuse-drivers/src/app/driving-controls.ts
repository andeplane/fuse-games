import { createGameMenu } from "fuse-ui";
import {
  createControllerRow,
  createRoundControls,
  createPlayScreen,
} from "fuse-ui";
import { NEUTRAL_INPUT } from "../game/sim/input.js";
import type { GameRoom } from "./driving-room.js";
import { drivingGuide } from "./driving-guide.js";
import { gameLink, party } from "./page-services.js";

export function createDrivingControls(game: GameRoom) {
  // Touch drivers steer with the same controls the keyboard writes, held while a finger is down.
  const touch = { ...NEUTRAL_INPUT };
  const pad = createControllerRow({
    className: "fui-controller fd-pad",
    buttons: [
      {
        label: "◀",
        keys: "ArrowLeft A",
        title: "Steer left",
        onPress: () => {
          if (!game.input.modalInput.blocked()) touch.left = true;
        },
        onRelease: () => (touch.left = false),
      },
      {
        label: "GAS",
        keys: "ArrowUp W",
        title: "Hold to accelerate",
        onPress: () => {
          if (!game.input.modalInput.blocked()) touch.gas = true;
        },
        onRelease: () => (touch.gas = false),
      },
      {
        label: "NITRO",
        keys: "Shift Space",
        title: "Use nitro",
        onPress: () => {
          if (!game.input.modalInput.blocked()) touch.nitro = true;
        },
        onRelease: () => (touch.nitro = false),
      },
      {
        label: "▶",
        keys: "ArrowRight D",
        title: "Steer right",
        onPress: () => {
          if (!game.input.modalInput.blocked()) touch.right = true;
        },
        onRelease: () => (touch.right = false),
      },
      {
        label: "ITEM",
        keys: "E",
        title: "Use your Battle item",
        onPress: () => {
          if (!game.input.modalInput.blocked()) {
            touch.item = true;
            game.input.drive();
          }
        },
        onRelease: () => {
          touch.item = false;
          game.input.drive();
        },
      },
    ] as const,
  });
  const roundControls = createRoundControls(drivingGuide);
  // The shared game menu, as in every game: the host's Back to lobby during a race and everyone's Main menu.
  const gameMenu = createGameMenu({
    ...drivingGuide,
    onLobby: () =>
      game.network.runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => {
      game.network.runtime.stop();
      location.href = gameLink();
    },
  });
  gameMenu.update({ canLobby: false, canLeave: !party });
  const touchDevice = window.matchMedia("(pointer: coarse)");
  game.race.element.append(pad.element, roundControls.element);
  // A phone's live race is the whole screen, drawn turned when the phone is upright; the pads move under the thumbs.
  const playScreen = createPlayScreen({
    stage: game.race.element,
    wide: true,
    onChange: () => {
      Object.assign(touch, NEUTRAL_INPUT);
      game.input.drive();
    },
  });
  return { gameMenu, pad, touchDevice, playScreen, roundControls, touch };
}
