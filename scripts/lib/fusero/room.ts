import assert from "node:assert/strict";
import { openPlayOptions, takeHostSeat } from "../main-menu.js";
import {
  type Preview,
  sample,
  bySlot,
  play,
  cameraSize,
  nativeScale,
  sourceTerrain,
  nativeKeys,
  chooseWeapons,
  configurationRoom,
  convergence,
  cameraContains,
  type Room,
} from "./inspect.js";
import { checkRoomControls } from "./room-controls.js";
async function joinRoom(
  { host, peer }: Room,
  { base, checkpointCoverage }: Preview,
) {
  // Save the completed solo flow before leaving its document for room creation.
  await checkpointCoverage(host);
  await host.goto(new URL("fusero/?mute", base).href);
  await openPlayOptions(host);
  await host
    .getByRole("checkbox", {
      name: "Shared TV + phone controllers",
      exact: true,
    })
    .check();
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  const code = new URL(host.url()).searchParams.get("room")!;
  await takeHostSeat(host, "Classic Ada");
  await peer.goto(new URL("fusero/?mute", base).href);
  await openPlayOptions(peer, "join");
  await peer.getByRole("textbox").fill(code);
  await peer.locator(".fui-join-code-button").click();
  await peer.waitForURL(/room=/);
  await peer.locator(".fui-roster-name", { hasText: "Classic Ada" }).waitFor();
  await takeHostSeat(peer, "Classic Bo");
  await host.locator(".fui-roster-name", { hasText: "Classic Bo" }).waitFor();
  await configurationRoom(host, false);
  await host
    .getByRole("button", { name: "Room settings", exact: true })
    .click();
  await host
    .getByRole("combobox", { name: "Weapons", exact: true })
    .selectOption("all");
  await Promise.all(
    [host, peer].map((page) =>
      page.waitForFunction(
        "window.fusero.state().settings.restrictionPreset === 'all'",
      ),
    ),
  );
  await host.keyboard.press("Escape");
  return code;
}

async function startRoom(
  { host, peer, tv }: Room,
  { code, base }: { code: string; base: string },
) {
  for (const page of [host, peer])
    assert.equal(
      await page
        .getByRole("combobox", { name: "Weapon slot 1", exact: true })
        .locator("option")
        .count(),
      38,
    );
  await chooseWeapons(host, "Classic Ada", [
    "Rifle",
    "Bazooka",
    "Grenade",
    "Shotgun",
    "Uzi",
  ]);
  await chooseWeapons(peer, "Classic Bo", [
    "Rifle",
    "Cannon",
    "Handgun",
    "Mini Rockets",
    "Shotgun",
  ]);
  await tv.goto(new URL(`fusero/?room=${code}&display=1&mute`, base).href);
  await tv.locator('.liero-room[data-phase="lobby"]').waitFor();
  await host.getByRole("button", { name: "START MATCH", exact: true }).click();
  await Promise.all([host, peer, tv].map(play));
  await host.locator(".liero-arena canvas").click();
  await host
    .getByRole("button", { name: "Open game menu", exact: true })
    .click();
  await host.locator(".fui-top-bar-menu[open]").waitFor();
  await host.keyboard.press("Escape");
  await host.waitForFunction(
    () => document.activeElement?.tagName === "CANVAS",
  );
  await Promise.all([cameraSize(host, 320, 240), cameraSize(peer, 320, 240)]);
}

async function checkCameras({ host, peer, tv }: Room) {
  const initial = await sample(host),
    phone = await sample(peer);
  await cameraSize(tv, initial.terrain.width, initial.terrain.height);
  const overview = await sample(tv);
  sourceTerrain(initial);
  sourceTerrain(phone);
  sourceTerrain(overview);
  await Promise.all([host, peer, tv].map(nativeScale));
  assert.equal(initial.worms.length, 2, "TV holds no player seat");
  assert.deepEqual(
    initial.seats
      .filter((seat) => !seat.watcher)
      .map((seat) => seat.name)
      .sort(),
    ["Classic Ada", "Classic Bo"],
  );
  assert.equal(initial.camera.overview, false);
  assert.equal(phone.camera.overview, false);
  assert.ok(
    cameraContains(initial.camera, bySlot(initial, 0)),
    "desktop follows its own worm",
  );
  assert.ok(
    cameraContains(phone.camera, bySlot(phone, 1)),
    "phone follows its own worm",
  );
  assert.ok(
    Math.abs(phone.camera.x + phone.camera.width / 2 - bySlot(phone, 1).x) < 5,
    "touch camera stays centred on its own worm",
  );
  assert.deepEqual(overview.camera, {
    x: 0,
    y: 0,
    width: initial.terrain.width,
    height: initial.terrain.height,
    overview: true,
  });
  await tv.locator(".liero-pad").waitFor({ state: "hidden" });
  await tv.locator(".liero-weapon-bar").waitFor({ state: "hidden" });
  return { initial, phone };
}

async function checkTouch(
  { host, peer, tv }: Room,
  { initial, phone }: Awaited<ReturnType<typeof checkCameras>>,
) {
  assert.ok(
    await peer.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "phone page has no horizontal overflow",
  );
  const fire = peer
    .locator(".liero-pad")
    .getByRole("button", { name: "FIRE", exact: true });
  await fire.scrollIntoViewIfNeeded();
  const box = await fire.boundingBox();
  assert.ok(
    box && box.width >= 44 && box.height >= 44,
    "phone controls retain touch-sized targets",
  );
  await peer
    .locator(".liero-pad")
    .getByRole("button", { name: "NEXT", exact: true })
    .tap();
  await host.waitForFunction(
    "window.fusero.state().world.worms.find(w=>w.slot===1).weapon===1",
  );
  await fire.tap();
  await host.waitForFunction(
    "window.fusero.state().world.worms.find(w=>w.slot===1).slots[1].charge<1",
  );
  await peer.setViewportSize({ width: 844, height: 390 });
  await cameraSize(peer, 320, 240);
  await peer.setViewportSize({ width: 393, height: 852 });
  await cameraSize(peer, 320, 240);
  await tv.setViewportSize({ width: 393, height: 852 });
  await cameraSize(tv, initial.terrain.width, initial.terrain.height);
  await tv.setViewportSize({ width: 1440, height: 900 });
}

async function checkRecovery(
  { host, peer, tv }: Room,
  { initial, phone }: Awaited<ReturnType<typeof checkCameras>>,
  { checkpointCoverage }: Preview,
) {
  await checkpointCoverage(peer);
  await peer.reload();
  await play(peer);
  await peer.waitForFunction(
    "window.fusero.state().seats.filter(s=>s.name==='Classic Bo'&&!s.watcher&&s.connected).length===1",
  );
  await cameraSize(peer, 320, 240);
  await peer.locator(".liero-pad").waitFor({ state: "visible" });
  const recovered = await sample(peer);
  assert.ok(
    cameraContains(recovered.camera, bySlot(recovered, 1)),
    "recovered phone follows the same player",
  );
  assert.deepEqual(recovered.terrain, initial.terrain);
  console.log(
    `Touch controls, resize, source-terrain reload and seat recovery passed; common hash tick ${await convergence([host, peer, tv])}`,
  );
  for (const page of [host, peer, tv]) {
    const s = await sample(page);
    assert.equal(s.audio.enabled, false);
    assert.equal(s.audio.loaded, 0);
    assert.equal(s.audio.voices, 0);
  }
}

export async function checkRoom(
  room: Room,
  preview: Preview,
  keys: Awaited<ReturnType<typeof nativeKeys>>,
) {
  const code = await joinRoom(room, preview);
  await startRoom(room, { code, base: preview.base });
  const cameras = await checkCameras(room);
  await checkRoomControls(room, cameras.initial, keys);
  await checkTouch(room, cameras);
  await checkRecovery(room, cameras, preview);
}
