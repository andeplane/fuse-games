import { installRoomLifecycle } from "fuse-network-fe";
import type { BombersRuntime } from "../online/runtime.js";
import type { DeviceId, BrowserInput } from "./input/index.js";

interface Bindings {
  runtime: BombersRuntime;
  input: BrowserInput;
  menu: { isOpen(): boolean; dispose(): void };
  history: { dispose(): void };
  dead(): boolean;
}
export function bindRoomControls({
  runtime,
  input,
  menu,
  history,
  dead,
}: Bindings): void {
  // WASD and Space, the touch pad and gamepads fly this device's gunship: presses fire at once, holds steer each frame.
  const flies = (device: DeviceId) =>
    device === "key:WASD" || !device.startsWith("key:");
  const pads = [0, 1, 2, 3].map((i): DeviceId => `pad:${i}`);
  const steering: DeviceId[] = ["key:WASD", "touch:0", ...pads];
  input.hub.onPress(
    (device) => !dead() && !menu.isOpen() && flies(device) && runtime.fire(),
  );
  const steer = () => {
    if (dead()) return;
    runtime.input(
      menu.isOpen()
        ? 0
        : steering.reduce((bits, d) => bits | input.hub.heldBy(d), 0),
    );
  };
  const poll = () => {
    if (dead()) return;
    input.hub.poll();
    steer();
    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
  // A key steers from its own event, once the hub has heard it, rather than from the next frame: up to a frame sooner.
  let pending: ReturnType<typeof setTimeout> | undefined;
  const keyed = () => {
    clearTimeout(pending);
    pending = setTimeout(steer, 0);
  };
  window.addEventListener("keydown", keyed);
  window.addEventListener("keyup", keyed);
  // A hidden page draws no frames to poll from: let go of everything at once (the sources forget their holds too).
  const release = () => {
    if (!dead()) runtime.input(0);
  };
  const hide = () => {
    if (document.hidden) release();
  };
  window.addEventListener("blur", release);
  document.addEventListener("visibilitychange", hide);
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      history.dispose();
      input.hub.dispose();
      menu.dispose();
      clearTimeout(pending);
      window.removeEventListener("keydown", keyed);
      window.removeEventListener("keyup", keyed);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", hide);
    },
    reload: () => location.reload(),
  });
}
