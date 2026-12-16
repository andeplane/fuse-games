import type { SongRoom } from "./room-screen.js";
import { registerPlaytestInput } from "fuse-ui/playtest-input";
import { installRoomLifecycle } from "fuse-network-fe";
import { COLUMNS } from "../engine/index.js";
import { actionOf, COLUMN_ACTIONS } from "./prefs.js";
import { SPEED_KEYS } from "./play-menu.js";
import { PAGE_KEYS, prefs, modifierHeld } from "./page-services.js";

const MENU_REOPEN_DELAY_MS = 100;

function preventStageZoom(stage: HTMLElement, controller: HTMLElement) {
  // A pinch or a double tap must never zoom the arrows away from under the thumbs.
  for (const type of ["gesturestart", "gesturechange", "dblclick"])
    for (const part of [stage, controller])
      part.addEventListener(type, (event) => event.preventDefault());
}

export class RoomKeys {
  private readonly roomApp: SongRoom;

  private readonly captured;

  private readonly stopPlaytestInput;
  constructor(roomApp: SongRoom) {
    this.roomApp = roomApp;

    installRoomLifecycle(window, {
      stop: () => {
        roomApp.events.history.dispose();
        roomApp.runtime.stop();
      },
      destroy: () => {
        this.stopPlaytestInput();
        roomApp.page.menu.dispose();
        roomApp.stage.playMenu.dispose();
        roomApp.lobby.lobbyBar.menu.dispose();
        roomApp.lobby.panel.dispose();
        roomApp.pads.songClock.stop();
        roomApp.run.scene.destroy();
        roomApp.pads.lab?.dispose();
        roomApp.pads.lab = undefined;
        roomApp.pads.labGone = true;
      },
      reload: () => location.reload(),
    });

    window.addEventListener("resize", () => {
      roomApp.layout.measurePlayHud();
      roomApp.run.scene.resize();
      roomApp.run.drawGraph();
    });
    this.captured = new Set<string>();

    document.addEventListener("keydown", this.keyDown);

    document.addEventListener("keyup", (event) => {
      for (let column = 0; column < COLUMNS; column++)
        roomApp.pads.lift(column, event.code, event.timeStamp);
      if (this.captured.delete(event.code)) event.preventDefault();
    });
    this.stopPlaytestInput = registerPlaytestInput(document, {
      cancel: () => roomApp.page.letGoAll(),
    });

    window.addEventListener("blur", () => roomApp.page.letGoAll());

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        roomApp.page.letGoAll();
        roomApp.lobby.panel.cancel();
        // Nobody is watching the arrows: a solo song waits.
        roomApp.page.pause();
      }
    });

    preventStageZoom(roomApp.stage.element, roomApp.layout.controller);
  }
  private readonly keyDown = (event: KeyboardEvent) => {
    const { roomApp } = this;
    if (
      roomApp.page.menu.isOpen() ||
      roomApp.page.modalOpen() ||
      roomApp.lobby.panel.busy ||
      modifierHeld(event)
    )
      return;
    if (this.handlePauseKey(event)) return;
    // A paused song takes no steps, nor does one under its menu; the buttons keep Enter, Space and Tab.
    if (roomApp.page.pauseClock.paused || roomApp.stage.playMenu.isOpen) return;
    if (!roomApp.run.model?.playing) return this.handleSelectionKey(event);
    this.handleSongKey(event);
  };

  // Keys: while this device plays, ours are swallowed so Space never scrolls or presses a focused button.
  private readonly typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLButtonElement && !this.roomApp.run.model?.playing);

  private handlePauseKey(event: KeyboardEvent) {
    // Escape pauses a solo song and takes the pause away again, and opens and closes a room's menu over its song;
    // the Escape that closed another menu does neither.
    if (
      event.code === "Escape" &&
      (this.roomApp.stage.playMenu.isOpen ||
        this.roomApp.menus.pausable() ||
        this.roomApp.menus.menuable())
    ) {
      event.preventDefault();
      if (
        event.repeat ||
        performance.now() - this.roomApp.page.menuClosedAt <
          MENU_REOPEN_DELAY_MS
      )
        return true;
      if (this.roomApp.stage.playMenu.isOpen) this.roomApp.menus.resume();
      else this.roomApp.menus.openMenu();
      return true;
    }
    return false;
  }

  private pickerFocus(target: EventTarget | null) {
    return (
      !this.typing(target) ||
      (target instanceof HTMLButtonElement &&
        this.roomApp.lobby.picker.element.contains(target))
    );
  }

  private playAgain(event: KeyboardEvent) {
    // A result that offers another go takes Enter as its main button, without the mouse.
    if (
      this.roomApp.run.model?.result?.host &&
      event.code === "Enter" &&
      !(event.target instanceof HTMLButtonElement)
    ) {
      event.preventDefault();
      this.roomApp.stage.resultPrimary();
      return true;
    }
    return false;
  }

  private handleSelectionKey(event: KeyboardEvent) {
    if (this.roomApp.connection.party || event.repeat) return;
    if (this.playAgain(event)) return;
    if (
      this.roomApp.run.model?.screen === "lobby" &&
      // The speeds are open over the select: their keys are not the carousel's.
      this.roomApp.lobby.lobbyBar.menu.panel.hidden &&
      // A cover, an arrow or a chip that was just clicked keeps the focus: the carousel's keys still turn it.
      this.pickerFocus(event.target) &&
      this.roomApp.lobby.picker.element.offsetParent !== null &&
      !PAGE_KEYS.has(event.code) &&
      this.roomApp.lobby.picker.key(event.code)
    )
      event.preventDefault();
  }

  private handleSongKey(event: KeyboardEvent) {
    if (this.typing(event.target)) return;
    const action = actionOf(prefs, event.code);
    // − and + change this device's speed in the middle of a song, unless the player made them step keys.
    const nudge = action ? undefined : SPEED_KEYS[event.code];
    if (nudge) {
      event.preventDefault();
      // One step a press: a held key does not run through every speed.
      if (!event.repeat) this.roomApp.menus.nudgeSpeed(nudge);
      return;
    }
    if (!action) return;
    event.preventDefault();
    this.captured.add(event.code);
    if (event.repeat) return;
    if (action === "item") this.roomApp.pads.throwItem(event.timeStamp);
    else
      this.roomApp.pads.press(
        COLUMN_ACTIONS.indexOf(action),
        event.code,
        event.timeStamp,
      );
  }
}
