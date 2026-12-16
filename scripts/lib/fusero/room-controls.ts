import assert from "node:assert/strict";
import {
  type Sample,
  sample,
  bySlot,
  ticks,
  nativeKeys,
  keyboardPreset,
  convergence,
  cameraContains,
  ropeAndJump,
  type Room,
} from "./inspect.js";
async function checkMovement(
  { host, peer }: Room,
  initial: Sample,
  keys: Awaited<ReturnType<typeof nativeKeys>>,
) {
  await host.keyboard.down("ArrowRight");
  await peer.waitForFunction(
    "window.fusero.state().world.worms.find(w=>w.slot===0).input & 2",
  );
  // Native carving is a press edge, not continuously held tunnel digging.
  for (let press = 0; press < 6; press++) {
    await host.keyboard.down("ArrowLeft");
    await peer.waitForFunction(
      "(window.fusero.state().world.worms.find(w=>w.slot===0).input & 3) === 3",
    );
    await host.keyboard.up("ArrowLeft");
    await ticks(host, 2);
  }
  await host.keyboard.up("ArrowRight");
  await peer.waitForFunction(
    "window.fusero.state().world.worms.find(w=>w.slot===0).input === 0",
  );
  const moved = await sample(host);
  assert.ok(
    bySlot(moved, 0).x !== bySlot(initial, 0).x ||
      bySlot(moved, 0).y !== bySlot(initial, 0).y,
    "real movement/carving advances the player",
  );
  assert.ok(
    cameraContains(moved.camera, bySlot(moved, 0)),
    "follow camera retains the moving worm",
  );
  await host.keyboard.down(keys.fire);
  await host.waitForFunction(
    "window.fusero.state().world.worms.find(w=>w.slot===0).slots[0].reloading",
  );
  await host.keyboard.up(keys.fire);
  await peer.waitForFunction(
    "window.fusero.state().world.worms.find(w=>w.slot===0).slots[0].reloading",
  );
  await ropeAndJump(host, 0);
}

async function checkChords(
  { host, peer }: Room,
  keys: Awaited<ReturnType<typeof nativeKeys>>,
) {
  // Original PC fire + rope is Ctrl+X, which must reach the game rather than
  // the platform's report shortcut while this player owns the controls.
  if (keys.mac) await keyboardPreset(host, "pc");
  await host.keyboard.down("ControlLeft");
  await host.keyboard.down("KeyX");
  await peer.waitForFunction(
    "(window.fusero.state().world.worms.find(w=>w.slot===0).input & 96) === 96",
  );
  assert.equal(
    await host.locator("dialog[open]").count(),
    0,
    "firing and throwing the rope must not open a report dialog",
  );
  await host.keyboard.up("KeyX");
  await peer.waitForFunction(
    "window.fusero.state().world.worms.find(w=>w.slot===0).input === 32",
  );
  await ticks(host, 3);
  assert.notEqual(
    bySlot(await sample(host), 0).rope,
    null,
    "the rope persists after X is released while firing",
  );
  await host.keyboard.up("ControlLeft");
  await peer.waitForFunction(
    "window.fusero.state().world.worms.find(w=>w.slot===0).input === 0",
  );
  assert.equal(await host.locator("dialog[open]").count(), 0);
  await host
    .getByRole("button", { name: "Open game menu", exact: true })
    .click();
  await host.getByRole("button", { name: /^Report · Ctrl\+X$/i }).click();
  const report = host.getByRole("dialog", { name: "Report", exact: true });
  await report.waitFor({ state: "visible" });
  await report.getByRole("button", { name: /^back$/i }).click();
  await report.waitFor({ state: "hidden" });
  await host.locator(".liero-arena canvas").click();
}

async function checkPresets({ host, peer, tv }: Room) {
  await keyboardPreset(host, "mac");
  const macKeys = await nativeKeys(host);
  assert.equal(macKeys.mac, true);
  await host.keyboard.down(macKeys.fire);
  await peer.waitForFunction(
    "window.fusero.state().world.worms.find(w=>w.slot===0).input & 32",
  );
  await host.keyboard.up(macKeys.fire);
  // Browsers can omit an arrow keyup while Command is held. Releasing native
  // Mac jump must clear the chord rather than leave a stale walking input.
  await host.keyboard.down("ArrowRight");
  await host.keyboard.down(macKeys.jump);
  await host.keyboard.up("ArrowRight");
  await host.keyboard.up(macKeys.jump);
  await peer.waitForFunction(
    "window.fusero.state().world.worms.find(w=>w.slot===0).input === 0",
  );
  await keyboardPreset(host, "pc");
  assert.equal((await nativeKeys(host)).mac, false);
  console.log(
    `Native PC/Mac presets, rope persistence/jump release and inventory replicated; common hash tick ${await convergence([host, peer, tv])}`,
  );
}

export async function checkRoomControls(
  room: Room,
  initial: Sample,
  keys: Awaited<ReturnType<typeof nativeKeys>>,
) {
  await checkMovement(room, initial, keys);
  await checkChords(room, keys);
  await checkPresets(room);
}
