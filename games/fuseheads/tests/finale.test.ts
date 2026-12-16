import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { parseHTML } from "linkedom";
import { createFinale } from "../src/art/finale.js";

const track = readFileSync(
  new URL("../src/art/finale-poses.bin", import.meta.url),
);

function theater(reduced = false, poses = new Response(new Uint8Array(track))) {
  const { document } = parseHTML("<!doctype html><html><body></body></html>");
  const host = document.body;
  // A DOM node provides add/removeEventListener with browser capture semantics.
  const win = document.createElement("div");
  const KeyEvent = document.defaultView!.Event;
  let scheduled: FrameRequestCallback | undefined;
  let signal: AbortSignal | undefined;
  Object.assign(win, {
    fetch: async (url: string, options: RequestInit) => {
      assert.ok(url.endsWith("/finale-poses.bin"));
      signal = options.signal ?? undefined;
      return poses;
    },
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame: (draw: FrameRequestCallback) => {
      scheduled = draw;
      return 1;
    },
    cancelAnimationFrame: () => {
      scheduled = undefined;
    },
  });
  Object.defineProperty(document, "defaultView", { value: win });
  const create = document.createElement.bind(document);
  const sprites: number[][] = [];
  const labels: string[] = [];
  const paint = {
    drawImage(_image: unknown, ...coords: number[]) {
      sprites.push(coords);
    },
    strokeText() {},
    fillText(text: string) {
      labels.push(text);
    },
  };
  Object.defineProperty(document, "createElement", {
    value: (tag: string) => {
      const node = create(tag);
      if (tag === "canvas") Object.assign(node, { getContext: () => paint });
      if (tag === "img") Object.assign(node, { decode: async () => {} });
      return node;
    },
  });
  const close = createFinale(host);
  const frame = (time: number) => {
    const draw = scheduled;
    assert.ok(draw, "a frame was scheduled");
    scheduled = undefined;
    sprites.length = 0;
    labels.length = 0;
    draw(time);
  };
  const escape = (repeat: boolean) => {
    const event = Object.assign(new KeyEvent("keydown", { cancelable: true }), {
      key: "Escape",
      repeat,
    });
    win.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return {
    host,
    close,
    frame,
    escape,
    sprites,
    labels,
    pending: () => !!scheduled,
    aborted: () => signal?.aborted,
  };
}

test("the real pose track advances at 60 Hz and closes after the final hold", async () => {
  const screen = theater();
  await setImmediate();
  const canvas = screen.host.querySelector("canvas")!;
  screen.frame(1000);
  assert.equal(canvas.dataset.ready, "true");
  assert.equal(canvas.getAttribute("aria-label"), "Bull Dog");
  assert.deepEqual(screen.sprites.at(-1)?.slice(4), [10, 10, 32, 32]);
  screen.frame(1033);
  assert.deepEqual(screen.sprites.at(-1)?.slice(4), [10, 10, 32, 32]);
  screen.frame(1034);
  assert.deepEqual(screen.sprites.at(-1)?.slice(4), [11, 11, 32, 32]);
  screen.frame(8100);
  assert.deepEqual(screen.labels, ["Raccoon"]);
  screen.frame(77999);
  assert.equal(screen.labels.length, 5);
  assert.equal(screen.labels[0], "Congratulations!");
  assert.equal(canvas.getAttribute("aria-label"), screen.labels.join(" "));
  assert.ok(screen.pending());
  screen.frame(78000);
  assert.equal(screen.host.childElementCount, 0);
  assert.ok(screen.aborted());
  assert.equal(screen.pending(), false);
});

test("reduced motion shows the last tableau without a loop until Continue is clicked", async () => {
  const screen = theater(true);
  await setImmediate();
  screen.frame(42);
  assert.equal(screen.labels.at(-1), "Trollsville thanks you!");
  assert.equal(screen.pending(), false);
  const skip = screen.host.querySelector("button")!;
  assert.equal(skip.textContent, "Continue");
  skip.click();
  assert.ok(screen.aborted());
  assert.equal(screen.host.childElementCount, 0);
});

test("Escape closes once even if the images are still decoding", async () => {
  const screen = theater();
  assert.equal(screen.escape(true), false);
  assert.equal(screen.escape(false), true);
  await setImmediate();
  screen.close();
  assert.equal(screen.escape(false), false, "the handler was removed");
  assert.equal(screen.host.childElementCount, 0);
  assert.equal(screen.pending(), false);
  assert.ok(screen.aborted());
});

test("missing, empty and partial pose records leave the host usable", async () => {
  for (const response of [
    new Response(null, { status: 404 }),
    new Response(),
    new Response(new Uint8Array(track.subarray(0, 8))),
  ]) {
    const screen = theater(false, response);
    await setImmediate();
    assert.equal(screen.host.childElementCount, 0);
    assert.ok(screen.aborted());
    assert.equal(screen.pending(), false);
  }
});
