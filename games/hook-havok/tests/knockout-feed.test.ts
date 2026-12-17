import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { parseHTML } from "linkedom";
import { createKnockoutFeed, SHOW_MS } from "../src/app/knockout-feed.js";
import { toView, type WorldView, type KeeperView } from "../src/engine/view.js";
import { createWorld } from "../src/engine/world.js";
import { keeperColor } from "../src/render/identity.js";

function roster() {
  const body = toView(createWorld());
  const keeper = (id: string, slot: number, name: string): KeeperView => ({
    id,
    slot,
    name,
    body,
    bot: false,
    connected: true,
    playing: true,
    spawnGuard: 0,
    power: { kind: "", left: 0, seconds: 0, charges: 0 },
    hits: 0,
    cooldown: 0,
    tally: {
      thrown: 0,
      knockouts: 0,
      selfKnockouts: 0,
      bombed: 0,
      zapped: 0,
      falls: 0,
      fate: "",
      by: "",
      powerUps: 0,
    },
  });
  return {
    ...body,
    keepers: [keeper("a", 0, "<i>Gold</i>"), keeper("b", 1, "Blue")],
  };
}

function setup(t: TestContext) {
  const { document } = parseHTML("<html><body></body></html>");
  const old = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    value: document,
    configurable: true,
  });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "document", old);
    else Reflect.deleteProperty(globalThis, "document");
  });
  const view: WorldView = roster();
  let time = 0;
  const feed = createKnockoutFeed(document.body, () => time);
  const list = document.querySelector("ol")!;
  feed.update(view, 1);
  function show({
    by,
    target,
    cause,
  }: Pick<WorldView["knockouts"][number], "by" | "target" | "cause">) {
    view.knockouts.push({
      by,
      target,
      cause,
      tick: view.knockouts.length + 1,
      x: 0,
      y: 0,
    });
    feed.update(view, 1);
    return list.firstElementChild as HTMLLIElement;
  }
  return {
    show,
    feed,
    list,
    update(at: number) {
      time = at;
      feed.update(view, 1);
    },
  };
}

test("bombs credit both players or identify a self-hit and never interpret keeper names as markup", (t) => {
  const { show, list, update } = setup(t);
  const row = show({ by: "a", target: "b", cause: "bomb" });
  assert.equal(row.textContent, "P1 <i>Gold</i> ✹ P2 Blue");
  assert.equal(row.querySelector("i"), null);
  const names = row.querySelectorAll<HTMLElement>(".feed-keeper");
  assert.deepEqual(
    [...names].map((el) => el.style.getPropertyValue("--keeper-color")),
    [keeperColor(0), keeperColor(1)],
  );
  const own = show({ by: "b", target: "b", cause: "bomb" });
  assert.equal(own.textContent, "P2 Blue ✹ own bomb");
  assert.equal(own.title, "Knocked out by their own bomb");
  update(SHOW_MS);
  assert.deepEqual([...list.children], [own, row]);
  update(SHOW_MS + 1);
  assert.equal(list.childElementCount, 0);
  assert.equal(list.hidden, true);
});

test("a hazard names a pusher only when the event credits one", (t) => {
  const { show, feed, list } = setup(t);
  const unassisted = show({ by: "", target: "b", cause: "hazard" });
  assert.equal(unassisted.textContent, "P2 Blue ⚡ zapped");
  const pushed = show({ by: "a", target: "b", cause: "hazard" });
  assert.equal(pushed.textContent, "P1 <i>Gold</i> ⚡ P2 Blue");
  assert.equal(pushed.title, "Pushed into a hazard after a hook hit");
  assert.equal(list.hidden, false);
  feed.reset();
  assert.equal(list.childElementCount, 0);
  assert.equal(list.hidden, true);
});
