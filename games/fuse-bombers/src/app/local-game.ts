import Phaser from "phaser";
import { RoundScene, type RoundSceneData } from "../render/round-scene.js";
import type { GameAudio } from "./audio/index.js";
import { Flow } from "./flow.js";
import { createBrowserInput } from "./input/index.js";
import { createBombersPlayScreen } from "./play-stage.js";

import { reportPlay } from "./online.js";
import { createLocalShell } from "./local-shell.js";

export function startLocalGame(
  game: Phaser.Game,
  audio: GameAudio,
  params: URLSearchParams,
) {
  // Every (re)start of the round scene needs the audio attached again; the attract round behind the lobby stays
  // silent so the lobby music plays.
  let detachAudio: (() => void) | undefined;
  let attractMode = true;
  const attachAudio = (): void => {
    detachAudio?.();
    const scene = game.scene.getScene(RoundScene.KEY);
    detachAudio = scene && !attractMode ? audio.attachRound(scene) : undefined;
  };
  // Scenes get their event emitter when the game boots.
  game.events.once(Phaser.Core.Events.READY, attachAudio);
  let flow: Flow | undefined;
  const { root, portal, roundControls, menu, showResult } = createLocalShell(
    game,
    audio,
    () => flow,
  );
  const input = createBrowserInput(window, { forceTouch: params.has("touch") });
  // A phone's live match is the whole screen: the arena, its overlay and the pads, turned when the phone is upright.
  const playScreen = createBombersPlayScreen({
    resize: (width, height) => game.scale.setGameSize(width, height),
    stage: document.getElementById("app") ?? document.body,
    riders: [root, input.touchLayer, roundControls.element],
    onChange: () => input.hub.cancel(),
  });
  flow = new Flow({
    playMetrics: reportPlay,
    input,
    root,
    seed: Number(params.get("seed")) || Math.floor(Math.random() * 2 ** 31),
    speed: Number(params.get("speed")) || 1,
    uiState: (state) => {
      playScreen.update(state.live);
      menu.update({
        canLobby: !state.lobby,
        spectator: state.spectator,
        controls: state.controls,
      });
      roundControls.update({
        round: state.round,
        visible: state.countdown && !menu.isOpen(),
        spectator: state.spectator,
        controls: state.controls,
      });
    },
    show: (source, players, attract) => {
      if (!attract) portal.close(); // A match started; screens.css hides the portal until the lobby.
      const data: RoundSceneData = { source, players };
      game.scene.start(RoundScene.KEY, data);
      attractMode = attract;
      attachAudio();
    },
    music: (kind) => audio.music(kind),
    result: showResult,
  });
  if (params.has("debug"))
    Object.assign(window, { fuseBombers: { game, flow, runner: flow, audio } }); // `runner.view` for browser-check.mjs
}
