import assert from "node:assert/strict";
import type { Page } from "playwright";
import { CLASSIC_WEAPONS } from "../../../games/fusero/src/engine/classic/catalog.js";
import { CLASSIC_LEVELS } from "../../../games/fusero/src/engine/classic/level.js";
export interface Room {
  host: Page;
  peer: Page;
  tv: Page;
}
export interface Preview {
  base: string;
  checkpointCoverage: (page: Page) => Promise<void>;
}
interface Camera {
  x: number;
  y: number;
  width: number;
  height: number;
  overview: boolean;
}
interface Worm {
  id: string;
  slot: number;
  x: number;
  y: number;
  aim: number;
  weapon: number;
  input: number;
  health: number;
  alive: boolean;
  rope: { state: string } | null;
  slots: { weaponId: number; charge: number; reloading: boolean }[];
}
export interface Sample {
  tick: number;
  hash: string;
  stage: string;
  phase: string;
  seats: {
    id: string;
    name: string;
    slot: number;
    bot: boolean;
    watcher: boolean;
    connected: boolean;
  }[];
  worms: Worm[];
  elapsedMs: number;
  nextId: number;
  terrain: { width: number; height: number; rowCount: number };
  level: string;
  camera: Camera;
  audio: { enabled: boolean; loaded: number; voices: number };
}
export const sample = (page: Page): Promise<Sample> =>
  page.evaluate(`(() => {
  const hook=window.fusero,s=hook.state(),w=s.world;
  return {tick:s.logTick,hash:hook.hash(),stage:s.stage,phase:w?.phase,seats:s.seats,
    worms:w?.worms.map(({id,slot,x,y,aim,weapon,input,health,alive,rope,slots}) =>
      ({id,slot,x,y,aim,weapon,input,health,alive,rope:rope?{state:rope.state}:null,slots}))??[],
    elapsedMs:w?.elapsedMs??0,nextId:w?.nextId??0,
    terrain:{width:w?.terrain.width??0,height:w?.terrain.height??0,rowCount:w?.terrain.rows.length??0},
    level:w?.settings.level??s.settings.level,
    camera:hook.camera(),audio:hook.audio()};
})()`);
export const weaponId = (name: string): number => {
  const weapon = CLASSIC_WEAPONS.find((weapon) => weapon.name === name);
  assert.ok(weapon, `native catalog contains ${name}`);
  return weapon.id;
};
export const bySlot = (s: Sample, slot: number): Worm => {
  const worm = s.worms.find((worm) => worm.slot === slot);
  assert.ok(worm, `worm in slot ${slot}`);
  return worm;
};
export async function play(page: Page): Promise<void> {
  await page.waitForFunction(
    "window.fusero?.state()?.stage === 'running' && window.fusero.state().world?.phase === 'play'",
    undefined,
    { timeout: 30_000 },
  );
}
export async function ticks(page: Page, count: number): Promise<void> {
  const before = (await sample(page)).tick;
  await page.waitForFunction(
    `window.fusero?.state()?.logTick >= ${before + count}`,
  );
}
export async function cameraSize(
  page: Page,
  width: number,
  height: number,
): Promise<void> {
  await page.waitForFunction(
    `(() => {const c=window.fusero?.camera();return c?.width===${width}&&c?.height===${height};})()`,
  );
}
export async function nativeScale(page: Page): Promise<void> {
  const scale = await page.evaluate<{
    render: {
      worldPixelsPerNativePixel: number;
      worm: { width: number; height: number };
      crosshair: { distance: number; width: number; height: number };
      pixelProjectile: { width: number; height: number };
    };
    canvasWidth: number;
    canvasHeight: number;
    camera: Camera;
  }>(`(() => {
    const c=document.querySelector('.liero-arena canvas');
    const camera=window.fusero.camera();
    return {render:window.fusero.scale(),canvasWidth:c.width,canvasHeight:c.height,camera};
  })()`);
  assert.deepEqual(scale.render, {
    worldPixelsPerNativePixel: 0.5,
    worm: { width: 10, height: 9 },
    crosshair: { distance: 16, width: 3, height: 3 },
    pixelProjectile: { width: 1, height: 1 },
  });
  assert.equal(scale.canvasWidth, scale.camera.width * 2);
  assert.equal(scale.canvasHeight, scale.camera.height * 2);
}
export function sourceTerrain(s: Sample): void {
  const level = CLASSIC_LEVELS.find((level) => level.id === s.level);
  assert.ok(level, `selected source level ${s.level} exists`);
  assert.deepEqual(s.terrain, {
    width: level.width,
    height: level.height,
    rowCount: level.height,
  });
}
export async function nativeKeys(
  page: Page,
): Promise<{ fire: string; jump: string; mac: boolean }> {
  const mac = await page.evaluate<boolean>(
    "window.fusero.keyboard().platform === 'mac'",
  );
  return {
    mac,
    fire: mac ? "AltLeft" : "ControlLeft",
    jump: mac ? "MetaLeft" : "AltLeft",
  };
}
export async function keyboardPreset(
  page: Page,
  platform: "pc" | "mac",
): Promise<void> {
  await page
    .getByRole("button", { name: "Open game menu", exact: true })
    .click();
  assert.equal(
    await page.getByRole("button", { name: /^Report · Ctrl\+X$/i }).count(),
    1,
    "the explicit reporting action remains available in the menu",
  );
  await page
    .getByRole("button", { name: "Player options", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Keyboard preset", exact: true })
    .selectOption(platform);
  await page.waitForFunction(
    `window.fusero.keyboard().platform === ${JSON.stringify(platform)}`,
  );
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: /^game controls$/i }).click();
  await page.getByRole("button", { name: "CONTROLS", exact: true }).click();
  for (const label of platform === "mac"
    ? ["Left Option", "Left Command"]
    : ["Left Ctrl", "Left Alt"])
    await page.waitForFunction(
      `document.querySelector('.fui-game-menu-controls')?.textContent.includes(${JSON.stringify(label)})`,
    );
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "BACK TO GAME", exact: true }).click();
  await page.waitForFunction(
    () => document.activeElement?.tagName === "CANVAS",
  );
}
export async function chooseWeapons(
  page: Page,
  playerName: string,
  names: string[],
): Promise<void> {
  assert.equal(names.length, 5);
  for (const [slot, name] of names.entries()) {
    const id = weaponId(name);
    await page
      .getByRole("combobox", { name: `Weapon slot ${slot + 1}`, exact: true })
      .selectOption(String(id));
    await page.waitForFunction(
      `(() => {const s=window.fusero.state(),p=s.seats.find(p=>!p.bot&&!p.watcher&&p.name===${JSON.stringify(playerName)});return p&&s.loadouts[p.id]?.[${slot}]===${id};})()`,
    );
  }
}
export async function configurationRoom(
  page: Page,
  solo: boolean,
): Promise<void> {
  const room = page.locator(".fui-room-configuration");
  await room.waitFor();
  assert.equal(await room.locator(".fui-invite").count(), solo ? 0 : 1);
  assert.equal(
    await room.locator(".fui-room-seats .fui-room-open-slot").count(),
    5,
  );
  assert.equal(
    await room
      .locator(".fui-room-configuration-content .liero-loadout")
      .count(),
    1,
  );
  const previousSize = page.viewportSize();
  for (const size of [
    { width: 1440, height: 1000 },
    { width: 844, height: 390 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(size);
    const geometry = await room.evaluate((root) => ({
      seats: root
        .querySelector(".fui-room-seats")!
        .getBoundingClientRect()
        .toJSON(),
      choices: root
        .querySelector(".fui-room-configuration-content")!
        .getBoundingClientRect()
        .toJSON(),
      scrollWidth: document.documentElement.scrollWidth,
      width: innerWidth,
    }));
    assert.ok(geometry.scrollWidth <= geometry.width + 1);
    if (size.width > 640)
      assert.ok(
        geometry.seats.right <= geometry.choices.left,
        "players stay left of game options",
      );
    else
      assert.ok(
        geometry.seats.bottom <= geometry.choices.top,
        "phone lists players before game options",
      );
    await page
      .getByRole("combobox", { name: "Weapon slot 5", exact: true })
      .scrollIntoViewIfNeeded();
    await page
      .getByRole("button", { name: "START MATCH", exact: true })
      .scrollIntoViewIfNeeded();
  }
  if (previousSize) await page.setViewportSize(previousSize);
}
export async function convergence(pages: Page[]): Promise<number> {
  const histories = pages.map(() => new Map<number, string>());
  let lastCommon = -1;
  // Input repair can revise a provisional hash: a later shared tick must converge.
  for (let attempt = 0; attempt < 100; attempt++) {
    const values = await Promise.all(pages.map(sample));
    values.forEach((value, index) =>
      histories[index]!.set(value.tick, value.hash),
    );
    for (const [tick, hash] of histories[0]!)
      if (histories.every((history) => history.has(tick))) {
        lastCommon = tick;
        if (histories.every((history) => history.get(tick) === hash))
          return tick;
      }
    await ticks(pages[0]!, 1);
  }
  throw new Error(
    `Native room replicas failed to converge; latest common tick ${lastCommon}`,
  );
}
export function cameraContains(camera: Camera, worm: Worm): boolean {
  return (
    worm.x >= camera.x - 3 &&
    worm.x <= camera.x + camera.width + 3 &&
    worm.y >= camera.y - 3 &&
    worm.y <= camera.y + camera.height + 3
  );
}
export async function ropeAndJump(page: Page, slot: number): Promise<void> {
  // Classic aims continuously, casts a travelling hook and retains it on key release.
  const keys = await nativeKeys(page);
  await page.keyboard.down("ArrowDown");
  await page.waitForFunction(
    `window.fusero.state().world.worms.find(w=>w.slot===${slot}).aim >= 50`,
  );
  await page.keyboard.up("ArrowDown");
  await page.keyboard.press("KeyX", { delay: 60 });
  await page.waitForFunction(
    `window.fusero.state().world.worms.find(w=>w.slot===${slot}).rope !== null`,
  );
  await ticks(page, 3);
  assert.notEqual(
    bySlot(await sample(page), slot).rope,
    null,
    "releasing the rope key retains the native rope",
  );
  await page.keyboard.press(keys.jump, { delay: 60 });
  await page.waitForFunction(
    `window.fusero.state().world.worms.find(w=>w.slot===${slot}).rope === null`,
  );
}
