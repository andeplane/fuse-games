import { visualFixture } from "../benchmark-fixture.js";
import { themes } from "../../../games/fuse-riders/src/render/themes.js";

export async function checkPresentation(recoveryBudgetMs: number) {
  const { mountArenaPresentation } = (await import(
    String("/games/fuse-riders/src/render/phaser/presentation.ts")
  )) as typeof import("../../../games/fuse-riders/src/render/phaser/presentation.js");
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "width:800px;height:450px";
  document.body.append(wrapper);
  let canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 900;
  wrapper.append(canvas);
  const presentation = mountArenaPresentation(canvas, (replacement) => {
    canvas = replacement;
  });
  let raf = 0;
  const render = () => {
    presentation.render(
      visualFixture(40),
      performance.now(),
      themes["neon-pixel"],
      "recovery-test",
    );
    raf = requestAnimationFrame(render);
  };
  render();
  const until = async (stage: string, predicate: () => boolean) => {
    const end = performance.now() + recoveryBudgetMs;
    while (!predicate()) {
      if (performance.now() > end)
        throw Error(
          `Presentation recovery timed out waiting for ${stage} (renderer=${canvas.dataset.renderer}, status=${canvas.dataset.rendererStatus})`,
        );
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    }
  };
  await until(
    "WebGL startup",
    () => canvas.dataset.renderer === "phaser-webgl",
  );
  const extension = canvas
    .getContext("webgl")!
    .getExtension("WEBGL_lose_context");
  if (!extension)
    throw Error("Context loss extension unavailable: recovery was not tested");
  extension.loseContext();
  await until(
    "context loss",
    () => canvas.dataset.rendererStatus === "context-lost",
  );
  extension.restoreContext();
  await until(
    "automatic restoration",
    () => canvas.dataset.rendererStatus === "restored",
  );
  const readPixel = () => {
    const gl = canvas.getContext("webgl")!;
    const pixel = new Uint8Array(4);
    gl.readPixels(200, 200, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return pixel[0]! + pixel[1]! + pixel[2]! > 0;
  };
  await until("restored pixels", readPixel);
  extension.loseContext();
  await until(
    "retry after unrecovered context loss",
    () => canvas.dataset.rendererStatus === "failed",
  );
  const oldCanvas = canvas;
  const retry = document.querySelector<HTMLButtonElement>(
    ".graphics-status:not([hidden]) button",
  )!;
  if (!retry || retry.hidden || retry.textContent !== "RETRY GRAPHICS")
    throw Error("No visible graphics retry action");
  retry.click();
  if (canvas === oldCanvas || oldCanvas.isConnected)
    throw Error("Retry did not replace failed GPU canvas");
  await until("WebGL retry", () => canvas.dataset.renderer === "phaser-webgl");
  await until("retry pixels", readPixel);
  wrapper.style.width = "400px";
  wrapper.style.height = "225px";
  await until(
    "retried backing size",
    () =>
      canvas.width === 400 * devicePixelRatio &&
      canvas.height === 225 * devicePixelRatio,
  );
  cancelAnimationFrame(raf);
  presentation.destroy();
  presentation.destroy();
  wrapper.remove();
  if (document.querySelector(".graphics-status"))
    throw Error("Disposal retained graphics status");
}
