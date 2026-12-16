import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { parseHTML } from "linkedom";
import { createHud } from "../src/app/hud.js";
import { bindControls } from "../src/app/controls.js";
import { LEFT, RIGHT } from "../src/game/index.js";
import { createMission } from "../src/sim/index.js";
import {
  TILE_WIDTH,
  TILE_HEIGHT,
  EXTRACTION_TICKS,
  SIM_HZ,
} from "../src/sim/types.js";

function screen(t: TestContext) {
  const { window } = parseHTML("<html><body></body></html>");
  const { document, HTMLElement } = window;
  for (const [key, value] of Object.entries({
    document,
    window,
    HTMLElement,
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  return window;
}

function missionMap(t: TestContext) {
  const { document, Event } = screen(t);
  const changes: boolean[] = [];
  const hud = createHud((open) => changes.push(open));
  document.body.append(hud.element, hud.panel);
  const open = hud.element.querySelector("button")!;
  const close = hud.panel.querySelector("button")!;
  const canvas = hud.panel.querySelector("canvas")!;
  const world = createMission(17, ["blue"]);
  return { world, hud, canvas, changes, open, close, document, Event };
}

function recordDrawing(canvas: HTMLCanvasElement) {
  const rects: string[] = [],
    dots: string[] = [],
    outlines: number[][] = [];
  const context = {
    fillStyle: "",
    beginPath() {},
    fill() {},
    fillRect() {
      rects.push(this.fillStyle);
    },
    arc() {
      dots.push(this.fillStyle);
    },
    strokeRect(...args: number[]) {
      outlines.push(args);
    },
  };
  Object.defineProperty(canvas, "getContext", { value: () => context });
  return { rects, dots, outlines };
}

test("fog hides keys and locked doors until the map has seen their tile", (t) => {
  const { world, hud, canvas } = missionMap(t);
  const { dots, rects } = recordDrawing(canvas);
  const tile = { x: 1, y: 1 };
  world.doors = [{ ...tile, horizontal: false, timer: 0, key: "blue" }];
  world.keys = [
    { x: tile.x * TILE_WIDTH, y: tile.y * TILE_HEIGHT, color: "yellow" },
  ];
  world.seen = world.tiles.map((row) => "0".repeat(row.length));
  hud.update(world, "blue");
  hud.toggle();
  assert.ok(!dots.includes("#f9cf64") && !rects.includes("#80b6ff"));
  world.seen[tile.y] = "1".repeat(world.width);
  hud.update(world, "blue");
  assert.ok(dots.includes("#f9cf64"));
  assert.ok(rects.includes("#80b6ff"));
});

test("completing the last objective unlocks the exit and the extraction countdown", (t) => {
  const { world, hud, canvas } = missionMap(t);
  const { outlines } = recordDrawing(canvas);
  const objective = {
    ...world.objective,
    description: "Visit the hall",
    done: 0,
    required: 1,
    flags: 0,
  };
  world.objectives = [objective];
  world.tiles = world.tiles.map((row, i) =>
    i === 1 ? ".EE" + ".".repeat(row.length - 3) : ".".repeat(row.length),
  );
  hud.update(world, "blue");
  hud.toggle();
  assert.match(hud.element.textContent!, /Visit the hall · 0\/1/);
  assert.equal(outlines.length, 0);
  objective.done = 1;
  hud.update(world, "blue");
  assert.match(hud.element.textContent!, /Rendezvous at extraction/);
  assert.deepEqual(outlines, [[9, 9, 14, 6]]);
  world.extraction = EXTRACTION_TICKS - SIM_HZ - 1;
  hud.update(world, "blue");
  assert.match(hud.element.textContent!, /Extracting · 2 s/);
  hud.toggle();
  hud.toggle();
  assert.equal(hud.panel.querySelector("li")?.textContent, "Visit the hall ✓");
  hud.reset();
  hud.toggle();
  assert.equal(hud.panel.hidden, true);
});

test("the map accepts one clean tap and rejects drag, cancel, stray release and a second finger", (t) => {
  const { world, hud, canvas, changes, open, close, document, Event } =
    missionMap(t);
  recordDrawing(canvas);
  hud.update(world, "blue");
  let target = open;
  Object.defineProperty(document, "elementFromPoint", { value: () => target });
  function touch(type: string, x = 0, identifier = 1, fingers = 1) {
    const point = { identifier, clientX: x, clientY: 0 };
    const touches = type === "end" ? [] : Array(fingers).fill(point);
    const event = Object.assign(
      new Event("touch" + type, { cancelable: true }),
      { touches, changedTouches: [point] },
    );
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }
  touch("start");
  touch("move", 13);
  touch("end");
  touch("start");
  touch("cancel");
  touch("end");
  touch("start");
  touch("end", 0, 2);
  touch("start", 0, 1, 2);
  touch("end");
  assert.deepEqual(changes, []);
  touch("start");
  touch("move", 12);
  assert.equal(touch("end", 12), true);
  open.click();
  assert.deepEqual(changes, [true]);
  target = close;
  touch("start");
  touch("end");
  assert.equal(open.getAttribute("aria-expanded"), "false");
  assert.deepEqual(changes, [true, false]);
});

test("shared keyboard movement stays on the correct seats and clears on blur and page hiding", (t) => {
  const win = screen(t);
  const { document, Event } = win;
  const one: number[] = [],
    two: number[] = [];
  const controls = bindControls(
    (bits) => one.push(bits),
    () => true,
    () => {},
    (bits) => two.push(bits),
  );
  t.after(() => controls.dispose());
  function key(code: string) {
    document.dispatchEvent(
      Object.assign(new Event("keydown", { cancelable: true }), { code }),
    );
  }
  key("KeyA");
  key("ArrowRight");
  assert.deepEqual([one.at(-1), two.at(-1)], [RIGHT, LEFT]);
  win.dispatchEvent(new Event("blur"));
  assert.deepEqual([one.at(-1), two.at(-1)], [0, 0]);
  key("ArrowRight");
  assert.equal(one.at(-1), RIGHT);
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: true,
  });
  document.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual([one.at(-1), two.at(-1)], [0, 0]);
});

test("a stick drag keeps its first contact until cancellation or lost capture", (t) => {
  const { Event } = screen(t);
  const moves: number[] = [],
    captures: number[] = [];
  const controls = bindControls(
    (bits) => moves.push(bits),
    () => true,
    () => {},
  );
  t.after(() => controls.dispose());
  const stick = controls.element.querySelector<HTMLElement>(".cf-stick")!;
  Object.assign(stick, {
    setPointerCapture: (id: number) => captures.push(id),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  });
  function move(type: string, pointerId: number, clientX: number) {
    stick.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), {
        pointerId,
        clientX,
        clientY: 50,
      }),
    );
  }
  move("pointerdown", 1, 50);
  move("pointermove", 1, 100);
  move("pointerdown", 2, 0);
  move("pointerup", 2, 0);
  assert.deepEqual(moves, [0, RIGHT]);
  assert.equal(stick.style.getPropertyValue("--dx"), "30%");
  move("pointercancel", 1, 90);
  move("pointermove", 1, 0);
  move("pointerdown", 2, 0);
  move("lostpointercapture", 2, 0);
  assert.deepEqual(captures, [1, 2]);
  assert.deepEqual(moves, [0, RIGHT, 0, LEFT, 0]);
  assert.ok(!stick.style.getPropertyValue("--dx"));
});
