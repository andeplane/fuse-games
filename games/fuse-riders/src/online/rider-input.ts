import type { RiderApp } from "./rider-app.js";
import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import {
  ControllerInputState,
  type ControllerInputMessage,
} from "../client/controller-state.js";
import { ControllerKeyboardBindings } from "../client/controller-keyboard.js";
import {
  ControllerGamepadBindings,
  readGamepads,
} from "../client/controller-gamepad.js";
import { ControllerPointerBindings } from "../client/controller-pointers.js";
import { node, setIfChanged } from "./dom.js";
import { installMobilePlayLayout } from "./mobile-play-layout.js";

const SEND_RELEASE = true;
const FORCE_RELEASE = true;
export class RiderInput {
  private readonly riderApp: RiderApp;

  readonly inputState;
  private readonly bindings;
  private readonly keyboard;
  private readonly localKeyboards;
  private readonly gamepads;
  private readonly gamepadStatus;
  readonly stopPlaytestInput;
  private gamepadFocused;
  readonly mobileLayout;

  constructor(riderApp: RiderApp) {
    this.riderApp = riderApp;
    this.inputState = new ControllerInputState({
      send: (message) => this.sendInput(message),
    });
    this.bindings = new ControllerPointerBindings(
      this.inputState,
      [
        [riderApp.lobby.leftButton, "left"],
        [riderApp.lobby.fireButton, "bomb"],
        [riderApp.lobby.rightButton, "right"],
      ],
      window,
      () => {},
      (x, y) => {
        const target = document.elementFromPoint(x, y);
        return [
          riderApp.lobby.leftButton,
          riderApp.lobby.fireButton,
          riderApp.lobby.rightButton,
        ].find(
          (button) =>
            target === button || Boolean(target && button.contains(target)),
        );
      },
      () => !playtestInputBlocked(document),
    );
    this.keyboard = new ControllerKeyboardBindings(
      this.inputState,
      () =>
        riderApp.session.joined &&
        !playtestInputBlocked(document) &&
        !riderApp.page.localPlayers &&
        !riderApp.session.roomEnded &&
        !this.mobileLayout.blocked() &&
        !this.roomDialogOpen() &&
        !document.hidden &&
        !riderApp.lobby.leftButton.disabled &&
        !Boolean(
          document.activeElement?.closest(
            'input,textarea,select,[contenteditable]:not([contenteditable="false"])',
          ),
        ),
      () => {
        for (const [button, control] of [
          [riderApp.lobby.leftButton, "left"],
          [riderApp.lobby.fireButton, "bomb"],
          [riderApp.lobby.rightButton, "right"],
        ] as const)
          button.classList.toggle("active", this.inputState.isHeld(control));
      },
    );

    window.addEventListener("keydown", (event) => this.keyboard.down(event));

    window.addEventListener("keyup", (event) => this.keyboard.up(event));
    this.localKeyboards = this.bindLocalkeyboards();

    window.addEventListener("keydown", (event) => {
      for (const localKeyboard of this.localKeyboards)
        localKeyboard.down(event);
    });

    window.addEventListener("keyup", (event) => {
      for (const localKeyboard of this.localKeyboards) localKeyboard.up(event);
    });
    this.gamepads = this.bindGamepads();

    this.gamepadStatus = node("p", "", "local-gamepads-status");
    this.stopPlaytestInput = registerPlaytestInput(document, {
      cancel: this.clearControls,
    });

    this.gamepadStatus.setAttribute("role", "status");

    this.gamepadStatus.hidden = true;

    if (riderApp.page.localPlayers)
      riderApp.page.app.append(this.gamepadStatus);
    this.gamepadFocused = document.hasFocus();

    window.addEventListener("blur", () => {
      this.gamepadFocused = false;
    });

    window.addEventListener("focus", () => {
      this.gamepadFocused = true;
    });
    this.mobileLayout = installMobilePlayLayout(
      riderApp.page.app,
      this.clearControls,
      riderApp.dialogs.dialogElements,
    );
  }

  roomDialogOpen() {
    return (
      this.riderApp.lobby.dialogs.current() !== undefined ||
      this.riderApp.menu.roomAccount.dialog.open ||
      this.riderApp.menu.topBarDialog.open
    );
  }

  readonly clearControls = () => {
    this.keyboard.clear();
    for (const localKeyboard of this.localKeyboards) localKeyboard.clear();
    this.bindings.clear(SEND_RELEASE, FORCE_RELEASE);
    for (const gamepad of this.gamepads) gamepad.clear();
  };

  pollGamepads() {
    if (!this.gamepads.length) return;
    const { pads, error } = readGamepads(navigator);
    const allowed =
      !playtestInputBlocked(document) &&
      this.gamepadFocused &&
      !document.hidden &&
      !this.riderApp.session.roomEnded &&
      !this.roomDialogOpen() &&
      !Boolean(
        document.activeElement?.closest(
          'input,textarea,select,[contenteditable]:not([contenteditable="false"])',
        ),
      );
    for (const gamepad of this.gamepads) gamepad.update(pads, allowed);
    const missing = this.gamepads
      .filter((pad) => !pad.connected)
      .map((pad) => `Pad ${pad.assignment.index + 1}`);
    const message =
      error ??
      (missing.length
        ? `${missing.join(", ")} disconnected — reconnect and release all controls to resume.`
        : "");
    setIfChanged(this.gamepadStatus, "textContent", message);
    setIfChanged(this.gamepadStatus, "hidden", !message);
  }
  private sendInput(message: ControllerInputMessage) {
    const { riderApp } = this;
    if (riderApp.session.roomEnded) return false;
    const controlsKey = `${message.left}:${message.right}:${message.bomb}`,
      changed = controlsKey !== riderApp.session.lastControls;
    if (changed) {
      const inputAt = riderApp.session.roomMetrics.noteInput();
      riderApp.session.benchmarkInput = { seq: message.seq, at: inputAt };
      riderApp.session.lastControls = controlsKey;
    }
    const sent = riderApp.network.runtime.command(message);
    if (riderApp.session.benchmark) {
      const steering = `${message.left}:${message.right}`;
      riderApp.session.sample({
        kind: "input",
        at: performance.now(),
        seq: message.seq,
        left: message.left,
        right: message.right,
        bomb: message.bomb,
        bombAction: message.bombAction,
        sent,
        steeringChanged: steering !== riderApp.session.lastSteering,
        matchId: riderApp.network.runtime.presentation()?.newer.matchId,
        round: riderApp.session.snapshot?.round,
        tick: riderApp.network.runtime.tick,
      });
      riderApp.session.lastSteering = steering;
    }
    if (changed || message.bombAction)
      riderApp.session.telemetry.log("input", {
        seq: message.seq,
        left: message.left,
        right: message.right,
        bomb: message.bomb,
        bombAction: message.bombAction,
        sent,
        tick: riderApp.network.runtime.tick,
      });
    return sent;
  }
  private bindLocalkeyboards() {
    const { riderApp } = this;
    return (riderApp.page.localPlayers ?? []).flatMap((player, index) => {
      if (!player.keys) return [];
      const state =
        index === 0
          ? this.inputState
          : new ControllerInputState({
              send: (message) =>
                !riderApp.session.roomEnded &&
                riderApp.network.runtime.localInput(
                  riderApp.network.runtime.localPlayerIds[index]!,
                  message,
                ),
            });
      return [
        new ControllerKeyboardBindings(
          state,
          () =>
            riderApp.session.joined &&
            !playtestInputBlocked(document) &&
            !riderApp.session.roomEnded &&
            !this.mobileLayout.blocked() &&
            !this.roomDialogOpen() &&
            !document.hidden &&
            !Boolean(
              document.activeElement?.closest(
                'input,textarea,select,[contenteditable]:not([contenteditable="false"])',
              ),
            ),
          () => {},
          player.keys,
        ),
      ];
    });
  }

  private bindGamepads() {
    const { riderApp } = this;
    return (riderApp.page.localPlayers ?? []).flatMap((player, index) => {
      if (!player.pad) return [];
      const state =
        index === 0
          ? this.inputState
          : new ControllerInputState({
              send: (message) =>
                !riderApp.session.roomEnded &&
                riderApp.network.runtime.localInput(
                  riderApp.network.runtime.localPlayerIds[index]!,
                  message,
                ),
            });
      return [
        new ControllerGamepadBindings(player.pad, state, () => {
          if (
            riderApp.session.snapshot?.phase === "matchOver" ||
            riderApp.session.snapshot?.phase === "lobby"
          )
            riderApp.lobby.start.click();
        }),
      ];
    });
  }
}
