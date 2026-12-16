import { Controls, Keys, Pads, Touch } from "./controls.js";
import { deviceFor } from "./briefing.js";
import { type Device } from "./guide.js";
import type { GameRoom } from "./room.js";
import { holdToFlap, listenToFlapPreference } from "./preferences.js";

export function createRoomControls(game: GameRoom) {
  // ---- controls ----
  const controls = new Controls(
      {
        input: (bits) => game.network.runtime.input(bits),
        press: () => {
          if (game.network.runtime.press()) game.match.presses += 1;
        },
        attack: () => {
          if (game.network.runtime.attack()) game.match.attacks += 1;
        },
      },
      () => performance.now(),
    ),
    keyboard = new Keys(controls),
    pads = new Pads(controls),
    touch = new Touch(controls);
  controls.setHoldToFlap(holdToFlap);
  // A pad is connected when the frame loop's poll last found one: the browser hands pads over only after a button is
  // pressed, so this follows one being plugged in or unplugged without the player touching the keyboard.
  const padConnected = () => pads.connected();
  const lessonDevice = (): Device =>
    deviceFor({
      last: controls.lastUsed(),
      pad: padConnected(),
      coarse: game.access.coarse,
      controller: false,
    });
  listenToFlapPreference((on) => controls.setHoldToFlap(on));
  return { keyboard, pads, controls, touch, padConnected, lessonDevice };
}
