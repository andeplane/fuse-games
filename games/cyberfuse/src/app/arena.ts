import { createGameMenu, createPlayScreen } from "fuse-ui";
import type { GameAudio } from "fuse-ui/game-audio";
import {
  registerPlaytestInput,
  playtestInputBlocked,
} from "fuse-ui/playtest-input";

import { createScene } from "../render/index.js";
import { createMissionSounds } from "../render/audio.js";
import { bindControls, guide } from "./controls.js";

import { createHud } from "./hud.js";
import type { CyberfuseRuntime } from "./runtime.js";
import type { CyberfuseView } from "../game/index.js";

type World = NonNullable<CyberfuseView["world"]>;

interface ArenaOptions {
  runtime: CyberfuseRuntime;
  audio: GameAudio;
  couch: boolean;
  display: boolean;
  home: () => string;
  phase: string;
  me: string;
}

function canControl(room: ArenaOptions, frame: CyberfuseView): boolean {
  const { display, couch } = room;
  return (
    room.phase === "running" &&
    !display &&
    !!frame.world?.actors.some(
      (a) =>
        (a.seat === room.me ||
          (couch && a.seat === room.runtime.localPlayerIds[1])) &&
        a.hp > 0,
    )
  );
}

export function createArena(
  arena: HTMLElement,
  canvas: HTMLCanvasElement,
  room: ArenaOptions,
) {
  const { audio, couch, home, display } = room;
  let canPlay = false;
  let lastWorld: World | null = null;
  let lastWorldTick = -1;
  let topOpen = false,
    gameMenuOpen = false,
    mapOpen = false;
  const pauseInspection = () => {
    controls.clear();
    room.runtime.setInspectionPaused(topOpen || gameMenuOpen || mapOpen);
    if (!topOpen && !gameMenuOpen && !mapOpen && room.phase === "running")
      canvas.focus({ preventScroll: true });
  };
  const hud = createHud((open) => {
      mapOpen = open;
      pauseInspection();
    }),
    scene = createScene(canvas, () => !couch && playScreen.mode() !== "off"),
    sounds = createMissionSounds(audio);
  const menu = createGameMenu({
    ...guide,
    onLobby: () => room.runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => {
      room.runtime.stop();
      location.href = home();
    },
    onOpenChange: (open) => {
      gameMenuOpen = open;
      pauseInspection();
    },
  });
  const controls = bindControls(
    (bits) => room.runtime.input(bits),
    () =>
      canPlay &&
      !menu.isOpen() &&
      !playtestInputBlocked(document) &&
      !document.querySelector("dialog[open]"),
    hud.toggle,
    couch
      ? (bits) => {
          const second = room.runtime.localPlayerIds[1];
          if (second) room.runtime.localInput(second, bits);
        }
      : undefined,
    () => mapOpen || gameMenuOpen || topOpen,
  );
  const stopReportControls = registerPlaytestInput(document, {
    cancel: controls.clear,
  });
  arena.append(canvas, hud.element, hud.panel, controls.element);
  // A phone's live mission is the whole screen with nothing to scroll; the camera fills any shape, never turned.
  const playScreen = createPlayScreen({
    stage: arena,
    onChange: () => controls.clear(),
  });

  function topChanged(open: boolean) {
    topOpen = open;
    pauseInspection();
  }
  function syncPilot(frame: CyberfuseView) {
    canPlay = canControl(room, frame);
  }

  function reset() {
    if (mapOpen) {
      mapOpen = false;
      room.runtime.setInspectionPaused(topOpen || gameMenuOpen);
    }
    controls.clear();
    hud.reset();
    sounds.reset();
    lastWorld = null;
    lastWorldTick = -1;
  }
  function showMission(world: World, previous: string) {
    room.runtime.flush();
    controls.element.hidden = !canPlay;
    if (
      lastWorldTick !== world.tick ||
      lastWorld !== world ||
      previous !== room.phase
    ) {
      scene.draw(world, display || couch ? undefined : room.me);
      hud.update(world, room.me);
      sounds.observe(world, room.me);
      lastWorld = world;
      lastWorldTick = world.tick;
    }
    if (previous !== room.phase && !display)
      canvas.focus({ preventScroll: true });
  }

  function dispose() {
    stopReportControls();
    menu.dispose();
    controls.dispose();
    scene.dispose();
  }
  return {
    topChanged,
    menu,
    syncPilot,
    reset,
    showMission,
    playScreen,
    dispose,
  };
}
