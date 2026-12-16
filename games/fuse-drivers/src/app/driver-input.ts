import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import { createModalInputGate } from "fuse-ui/modal-input";
import { NEUTRAL_INPUT } from "../game/sim/input.js";
import type { GameRoom } from "./driving-room.js";
import { keyboardControls } from "./keyboard.js";
import { probe, stadiumTheme } from "./page-services.js";

export function createDriverInput(game: GameRoom) {
  const board = keyboardControls(
    () => game.events.latest?.phase !== "running" || modalInput.blocked(),
    drive,
  );
  function drive() {
    if (game.access.display || !game.events.latest) return;
    const keys = board.read();
    game.network.runtime.drive(
      modalInput.blocked()
        ? NEUTRAL_INPUT
        : {
            left: keys.left || game.pads.touch.left,
            right: keys.right || game.pads.touch.right,
            gas: !!(keys.gas || game.pads.touch.gas),
            brake: false,
            nitro: keys.nitro || game.pads.touch.nitro,
            item: !!(
              game.events.latest.race?.battle &&
              (keys.item || game.pads.touch.item)
            ),
            itemAlt: false,
          },
    );
  }
  if (probe) {
    Reflect.set(window, "__driversRaceProbe", () => {
      const state = game.network.runtime.roomState();
      const metrics = game.network.runtime.metrics();
      return {
        phase: state?.race?.phase,
        track: state?.race?.trackName,
        mode: state?.settings.mode,
        theme: stadiumTheme,
        held: state?.race?.battle?.slots.map((slot) => slot.held),
        bombs: state?.race?.battle?.bombs.length,
        tick: state?.tick,
        hashChecks: metrics.hashChecks,
        mismatches: metrics.mismatches,
        trucks: state?.race?.trucks.map((truck) => ({
          x: truck.motion.x,
          y: truck.motion.y,
          nitros: truck.nitros,
          tires: truck.upgrades?.tires,
        })),
      };
    });
  }
  const cancel = () => {
    board.clear();
    Object.assign(game.pads.touch, NEUTRAL_INPUT);
    game.network.runtime.drive(NEUTRAL_INPUT);
  };
  const stopPlaytestInput = registerPlaytestInput(document, {
    cancel,
  });
  const modalInput = createModalInputGate({
    isOpen: () =>
      playtestInputBlocked(document) ||
      !!document.querySelector("dialog[open]"),
    observe: (change) => {
      const observer = new MutationObserver(change);
      observer.observe(document.body, {
        attributes: true,
        subtree: true,
        attributeFilter: ["open"],
      });
      return () => observer.disconnect();
    },
    cancel,
  });
  return { modalInput, drive, stopPlaytestInput, board };
}
