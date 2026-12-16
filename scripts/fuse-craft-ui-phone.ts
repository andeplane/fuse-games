import assert from "node:assert/strict";
import type { Page } from "playwright";
import {
  resizePhone,
  output,
  view,
  zoomOut,
  start,
  cancelled,
  geometry,
} from "./fuse-craft-ui-driver.js";
async function checkPhoneGestures(phone: Page, name: string) {
  await start(phone);
  await geometry(phone);
  await resizePhone(phone, { width: 320, height: 568 });
  await geometry(phone);
  await phone.screenshot({ path: `${output}/${name}-narrow.png` });
  await resizePhone(phone, { width: 390, height: 844 });
  await phone.screenshot({ path: `${output}/${name}-phone.png` });
  if (name === "chromium") {
    const cdp = await phone.context().newCDPSession(phone);
    const before = await view(phone);
    const selected = await phone.locator(".tile-heading").innerText();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: 150, y: 320, id: 1 },
        { x: 240, y: 320, id: 2 },
      ],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        { x: 95, y: 320, id: 1 },
        { x: 295, y: 320, id: 2 },
      ],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    const pinched = await view(phone);
    assert.ok(pinched[2]! < before[2]!, "two-finger spread must zoom in");
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: 210, y: 380, id: 1 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: 120, y: 280, id: 1 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    assert.notDeepEqual(await view(phone), pinched, "one finger must pan");
    assert.equal(
      await phone.locator(".tile-heading").innerText(),
      selected,
      "touch gestures must not select",
    );
  }
}
async function checkPhoneBuild(phone: Page, name: string) {
  await zoomOut(phone);
  await phone.locator('[data-action="panel-research"]').tap();
  await phone.locator('.command-card[data-panel="research"]').waitFor();
  await geometry(phone);
  // Growth becomes affordable as sandbox insight accrues, so tapping it may
  // start research. Ballistics stays greyed out until Excitation is done.
  await phone.locator('[data-action="next-command-page"]').tap();
  const locked = phone.locator('[data-action="research-ballistics"]');
  await locked.waitFor();
  assert.equal(
    await locked.getAttribute("aria-disabled"),
    "true",
    "Ballistics is locked behind Excitation",
  );
  const grey = (await locked.boundingBox())!;
  await phone.touchscreen.tap(
    grey.x + grey.width / 2,
    grey.y + grey.height / 2,
  );
  await phone
    .locator("#help-research-ballistics")
    .waitFor({ state: "visible" });
  assert.match(
    await phone.locator("#help-research-ballistics").innerText(),
    /Siege towers[\s\S]*Research Excitation first/,
    "tapping a greyed-out command shows its help and missing requirement",
  );
  await phone.screenshot({ path: `${output}/${name}-phone-research.png` });
  await phone
    .locator('[data-action="close-panel"]')
    .filter({ visible: true })
    .tap();
  await geometry(phone);
  await phone.locator('.terrain-layer [data-cell="14"]').tap();
  await phone.locator('[data-action="panel-build"]').tap();
  await phone
    .locator('[data-action="build-neuron"]')
    .waitFor({ state: "visible" });
  await geometry(phone);
  await phone.locator('[data-action="build-neuron"]').tap();
  await phone.locator('.terrain-layer [data-cell="14"]').tap();
  await cancelled(phone, false);
  await phone.waitForFunction(
    () =>
      Number(
        document
          .querySelector('[data-action="build-neuron"] [role="progressbar"]')
          ?.getAttribute("aria-valuenow"),
      ) > 0,
  );
  await phone.screenshot({ path: `${output}/${name}-build.png` });
}
async function checkLandscape(phone: Page, name: string) {
  await resizePhone(phone, { width: 568, height: 320 });
  await zoomOut(phone);
  // The readable minimum zoom no longer fits an entire arena into a short
  // landscape viewport. Pan normally to bring the target into view.
  const target = (await phone
    .locator('.terrain-layer [data-cell="26"]')
    .boundingBox())!;
  const battlefield = (await phone.locator("#nd-viewport").boundingBox())!;
  const cx = battlefield.x + battlefield.width / 2;
  const cy = battlefield.y + battlefield.height / 2;
  await phone.mouse.move(cx, cy);
  await phone.mouse.down();
  await phone.mouse.move(
    cx + cx - target.x - target.width / 2,
    cy + cy - target.y - target.height / 2,
    { steps: 6 },
  );
  await phone.mouse.up();
  await geometry(phone);
  await phone.screenshot({ path: `${output}/${name}-landscape.png` });
  await phone.locator('.terrain-layer [data-cell="26"]').tap();
  await phone.locator('[data-action="build-tower"]').focus();
  const tooltip = phone.locator("#help-build-tower");
  await tooltip.waitFor({ state: "visible" });
  assert.match(await tooltip.innerText(), /connected support/);
  const scrollable = await tooltip.evaluate(
    (el) => el.scrollHeight > el.clientHeight,
  );
  const helpBox = (await tooltip.boundingBox())!;
  const beforeHelpScroll = await view(phone);
  await phone.mouse.move(
    helpBox.x + helpBox.width / 2,
    helpBox.y + helpBox.height / 2,
  );
  // Playwright mobile WebKit cannot synthesize wheel or swipe scrolling.
  // Chromium checks actual scroll routing; both check the scrollable layout.
  if (name === "chromium" && scrollable) {
    await phone.mouse.wheel(0, 180);
    await phone.waitForFunction(
      () => document.querySelector("#help-build-tower")!.scrollTop > 0,
    );
  }
  assert.deepEqual(
    await view(phone),
    beforeHelpScroll,
    "scrolling requirements must not zoom the map",
  );
  await phone.screenshot({ path: `${output}/${name}-landscape-help.png` });
  await phone.locator('[data-action="build-tower"]').tap();
  await phone.locator('.terrain-layer [data-cell="26"]').hover();
  const instructions = (await phone
    .locator(".placement-instructions")
    .boundingBox())!;
  const dock = (await phone.locator(".command-dock").boundingBox())!;
  assert.ok(
    instructions.y >= dock.y && instructions.y + instructions.height <= 321,
    "placement instructions stay inside short dock",
  );
  await phone.screenshot({
    path: `${output}/${name}-landscape-placement.png`,
  });
  await phone.locator('[data-action="cancel-placement"]').tap();
}
export async function checkPhone(phone: Page, name: string) {
  await checkPhoneGestures(phone, name);
  await checkPhoneBuild(phone, name);
  await checkLandscape(phone, name);
}
