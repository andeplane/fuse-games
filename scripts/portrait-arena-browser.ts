/** Isolated renderer fixtures plus offline solo input/layout: no occupied rooms or network impairment. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium, webkit } from "playwright";

const server = await createServer({
  server: { port: 0, host: "127.0.0.1", hmr: false },
});
await server.listen();
const address = server.httpServer!.address();
if (!address || typeof address === "string") throw Error("No server");
const base = `http://127.0.0.1:${address.port}/`;
const browserName = process.env.BROWSER ?? "chrome";
const browser =
  browserName === "webkit"
    ? await webkit.launch()
    : await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 900, height: 1000 },
  deviceScaleFactor: 2,
});
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await mkdir("artifacts", { recursive: true });
  await page.addInitScript("window.__name = value => value");
  await page.goto(`${base}?room=INVALID`);
  await page.getByText("Invalid room code", { exact: true }).waitFor();
  const results = await page.evaluate(async () => {
    const { checkPortrait } = (await import(
      String("/scripts/lib/riders/portrait.ts")
    )) as typeof import("./lib/riders/portrait.js");
    return checkPortrait();
  });
  for (const result of results)
    await writeFile(
      `artifacts/portrait-${browserName}-${result.name}.png`,
      Buffer.from(result.data.split(",")[1]!, "base64"),
    );
  // Both a touch phone and a narrow mouse window get a usable portrait game.
  async function checkSolo(hasTouch: boolean) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch,
      deviceScaleFactor: 2,
    });
    const solo = await context.newPage();
    solo.on("pageerror", (error) => errors.push(error.message));
    await solo.goto(`${base}?solo=1&mute`);
    await solo.locator(".mobile-play.mobile-portrait").waitFor();
    await solo.waitForFunction(
      () =>
        document.querySelector("canvas")?.dataset.arenaOrientation ===
        "portrait",
    );
    const canvas = solo.locator(".online-arena");
    assert.ok(
      await canvas.evaluate(
        (e) =>
          (e as HTMLCanvasElement).height / (e as HTMLCanvasElement).width >
          1.7,
      ),
    );
    const left = solo.locator(".online-controls button").first();
    await left.dispatchEvent("pointerdown", {
      pointerId: 41,
      pointerType: hasTouch ? "touch" : "mouse",
      button: 0,
    });
    assert.match((await left.getAttribute("class")) ?? "", /active/);
    await solo.locator(".mobile-tools-toggle").click();
    assert.doesNotMatch(
      (await left.getAttribute("class")) ?? "",
      /active/,
      "opening menu cancels held steering",
    );
    await solo
      .getByRole("button", { name: "BACK TO LOBBY", exact: true })
      .click();
    await solo.locator(".phone-lobby").waitFor();
    await solo.getByRole("button", { name: "START RACE", exact: true }).click();
    await solo
      .locator(".mobile-play.mobile-portrait:not(.mobile-tools-open)")
      .waitFor();
    await solo.screenshot({
      path: `artifacts/portrait-solo-${browserName}-${hasTouch ? "touch" : "mouse"}.png`,
    });
    async function checkControls() {
      const buttons = solo.locator(".online-controls > button");
      const [leftBox, bombBox, rightBox] = await Promise.all(
        [0, 1, 2].map((index) => buttons.nth(index).boundingBox()),
      );
      assert.ok(leftBox && bombBox && rightBox);
      assert.ok(bombBox.y < leftBox.y && leftBox.x < rightBox.x);
      assert.ok(Math.abs(bombBox.width - leftBox.width * 2) < 5);
      for (let column = 0; column < 3; column++) {
        const button = buttons.nth(column);
        const box = await button.boundingBox();
        assert.ok(box);
        assert.deepEqual(
          box,
          [
            { x: 0, y: 422, width: 195, height: 422 },
            { x: 0, y: 0, width: 390, height: 422 },
            { x: 195, y: 422, width: 195, height: 422 },
          ][column],
        );
        for (const y of [
          box.y + 100,
          box.y + box.height / 2,
          box.y + box.height - 6,
        ]) {
          const x = box.x + box.width / 2;
          assert.ok(
            await button.evaluate(
              (element, { x, y }) => {
                const target = document.elementFromPoint(x, y);
                return target === element || element.contains(target);
              },
              { x, y },
            ),
            "HUD, arena and hints let touches reach the control beneath",
          );
          await solo.mouse.move(x, y);
          await solo.mouse.down();
          assert.match((await button.getAttribute("class")) ?? "", /active/);
          assert.equal(
            await button.evaluate(
              (element) => getComputedStyle(element).backgroundColor,
            ),
            "rgba(0, 0, 0, 0)",
            "held touch regions stay invisible",
          );
          await solo.mouse.up();
          assert.doesNotMatch(
            (await button.getAttribute("class")) ?? "",
            /active/,
          );
        }
      }
      return buttons;
    }
    const buttons = await checkControls();

    async function checkRotation() {
      const zone = (await left.boundingBox())!;
      const armedFireShadow = await buttons.nth(1).evaluate((button) => {
        const wasArmed = button.classList.contains("gun-armed");
        button.classList.add("gun-armed");
        const shadow = getComputedStyle(button).boxShadow;
        button.classList.toggle("gun-armed", wasArmed);
        return shadow;
      });
      assert.equal(
        armedFireShadow,
        "none",
        "weapon readiness does not obscure the arena with a glow",
      );
      await solo.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2);
      await solo.mouse.down();
      assert.match((await left.getAttribute("class")) ?? "", /active/);
      await solo.setViewportSize({ width: 844, height: 390 });
      await solo.waitForFunction(
        () =>
          document.querySelector("canvas")?.dataset.arenaOrientation ===
          "landscape",
      );
      assert.doesNotMatch(
        (await left.getAttribute("class")) ?? "",
        /active/,
        "rotation cancels held input",
      );
      await solo.mouse.up();
      await solo.setViewportSize({ width: 390, height: 844 });
      await solo.waitForFunction(
        () =>
          document.querySelector("canvas")?.dataset.arenaOrientation ===
          "portrait",
      );
    }
    await checkRotation();

    await context.close();
  }
  for (const hasTouch of [true, false]) {
    await checkSolo(hasTouch);
  }

  assert.deepEqual(errors, []);
  console.log(
    `${browserName}: portrait WebGL/Canvas, both themes, all maps, upright avatars/labels, resize, solo touch/mouse controls passed`,
  );
} finally {
  await browser.close();
  await server.close();
}
