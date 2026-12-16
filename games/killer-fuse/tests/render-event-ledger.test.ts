import test from "node:test";
import assert from "node:assert/strict";
import { type GameEvent } from "../src/engine/index.js";
import {
  EventLedger,
  HeldPlans,
  HELD_PATIENCE,
  isLoud,
  loudIdentity,
  eventKey,
  stands,
  type TickEvents,
} from "../src/render/event-ledger.js";
import { NO_ART, bodyLift, type Plan } from "../src/render/effect-plan.js";
import { planEvent } from "../src/render/effects.js";
import { openingView, withUnit } from "./render-kit.js";
import { sounds } from "./render-effects-kit.js";

const tick = (at: number, events: GameEvent[]): TickEvents => ({
  tick: at,
  events,
});
const heard = (ledger: EventLedger, ...ticks: TickEvents[]): GameEvent[] =>
  ledger.fresh(ticks).map((occurrence) => occurrence.event);

test("a tick fed again does not fire its events twice", () => {
  const ledger = new EventLedger();
  const kill: GameEvent = { type: "kill", victim: 1, killer: 3 };
  const events: GameEvent[] = [kill, { type: "berryRegrow" }];
  assert.deepEqual(ledger.fresh([tick(120, events)]), [
    { tick: 120, index: 0, event: kill },
    { tick: 120, index: 1, event: events[1] },
  ]);
  assert.deepEqual(ledger.fresh([tick(120, events)]), []);
  assert.deepEqual(
    ledger.fresh([
      tick(
        120,
        events.map((event) => ({ ...event })),
      ),
    ]),
    [],
  );
});

test("several ticks folded at once are all heard, oldest first", () => {
  const ledger = new EventLedger();
  const early: GameEvent = { type: "kill", victim: 1, killer: 3 };
  const late: GameEvent = { type: "berryPickup", slot: 2, pile: 0 };
  assert.deepEqual(ledger.fresh([tick(114, [early]), tick(120, [late])]), [
    { tick: 114, index: 0, event: early },
    { tick: 120, index: 0, event: late },
  ]);
  assert.deepEqual(
    heard(ledger, tick(117, []), tick(120, [late])),
    [],
    "the newest tick again, from the frame that carries it",
  );
});

test("a rollback that changes what happened on a tick shows the new outcome only", () => {
  const ledger = new EventLedger();
  const first: GameEvent = { type: "kill", victim: 1, killer: 3 };
  const second: GameEvent = { type: "kill", victim: 3, killer: 1 };
  assert.equal(heard(ledger, tick(120, [first])).length, 1);
  assert.equal(heard(ledger, tick(123, [])).length, 0);
  assert.deepEqual(heard(ledger, tick(120, [first, second])), [second]);
  assert.deepEqual(
    heard(ledger, tick(123, [first])),
    [first],
    "the same event on another tick is another event",
  );
  assert.deepEqual(
    heard(ledger, tick(123, [second])),
    [second],
    "a rollback that changed who died at the same index is news",
  );
  assert.notEqual(eventKey(120, 0, first), eventKey(120, 0, second));
  assert.notEqual(eventKey(120, 0, first), eventKey(120, 1, first));
  assert.equal(eventKey(120, 0, first), "120:kill,1,3#0");
});

test("a rollback that moves an impact by a pixel is not a new impact", () => {
  const ledger = new EventLedger();
  const clash: GameEvent = { type: "glance", a: 0, b: 3, x: 105, y: 91 };
  const moved: GameEvent = { type: "glance", a: 0, b: 3, x: 106, y: 92 };
  const others: GameEvent = { type: "glance", a: 0, b: 4, x: 105, y: 91 };
  assert.equal(eventKey(120, 0, clash), eventKey(120, 0, moved));
  assert.equal(eventKey(120, 0, clash), "120:glance,0,3#0");
  assert.deepEqual(heard(ledger, tick(120, [clash])), [clash]);
  assert.deepEqual(heard(ledger, tick(120, [moved])), []);
  assert.deepEqual(heard(ledger, tick(120, [others])), [others]);
  const used: GameEvent = {
    type: "gateUse",
    slot: 1,
    gate: 0,
    kind: "warrior",
    x: 10,
    y: 20,
  };
  assert.equal(eventKey(120, 2, used), "120:gateUse,1,0,warrior#2");
});

test("loud events are the deaths and the win, and stand while the view shows them", () => {
  const kill: GameEvent = { type: "kill", victim: 1, killer: 3 };
  const queen: GameEvent = {
    type: "queenKill",
    victim: 0,
    killer: 3,
    eggsLeft: 1,
  };
  const won: GameEvent = { type: "victory", team: 1, kind: "military" };
  assert.ok(isLoud(kill) && isLoud(queen) && isLoud(won));
  assert.equal(isLoud({ type: "berryRegrow" }), false);
  assert.equal(isLoud({ type: "glance", a: 0, b: 3, x: 1, y: 1 }), false);
  const alive = openingView();
  assert.equal(stands(kill, alive), false, "the victim is alive: overturned");
  assert.equal(stands(kill, withUnit(alive, 1, { dead: true })), true);
  assert.equal(stands(queen, withUnit(alive, 0, { dead: true })), true);
  assert.equal(stands(kill, { ...alive, units: [] }), false);
  assert.equal(stands(won, alive), false);
  assert.equal(
    stands(won, { ...alive, winner: { team: 1, kind: "military" } }),
    true,
  );
  assert.equal(
    stands(won, { ...alive, winner: { team: 1, kind: "snail" } }),
    false,
  );
  assert.equal(stands({ type: "berryRegrow" }, alive), true);
});

test("a held sound plays once its tick is confirmed and the kill still stands", () => {
  const held = new HeldPlans();
  const kill: GameEvent = { type: "kill", victim: 1, killer: 3 };
  const dead = withUnit(openingView(), 1, { dead: true });
  const plan: Plan = {
    effects: [],
    sounds: [{ name: "kill", volume: 1, pan: 0 }],
    shake: 0,
  };
  held.hold(120, kill, plan);
  assert.deepEqual(held.release(117, 120, dead), [], "not confirmed yet");
  assert.equal(held.size, 1);
  assert.deepEqual(held.release(120, 123, dead), [plan]);
  assert.equal(held.size, 0);
  assert.deepEqual(held.release(126, 126, dead), [], "played once");
});

test("a held sound of a kill a rollback erased is dropped, not played late", () => {
  const held = new HeldPlans();
  const kill: GameEvent = { type: "kill", victim: 1, killer: 3 };
  const plan: Plan = {
    effects: [],
    sounds: [{ name: "kill", volume: 1, pan: 0 }],
    shake: 0,
  };
  held.hold(120, kill, plan);
  assert.deepEqual(held.release(120, 120, openingView()), []);
  assert.equal(held.size, 0);
  held.hold(120, kill, plan);
  held.clear();
  assert.equal(held.size, 0);
});

test("a tick that is never confirmed plays its sound after a while, and the held list is bounded", () => {
  const held = new HeldPlans();
  const kill: GameEvent = { type: "kill", victim: 1, killer: 3 };
  const dead = withUnit(openingView(), 1, { dead: true });
  const plan: Plan = {
    effects: [],
    sounds: [{ name: "kill", volume: 1, pan: 0 }],
    shake: 0,
  };
  held.hold(120, kill, plan);
  assert.deepEqual(held.release(-1, 120 + HELD_PATIENCE - 1, dead), []);
  assert.deepEqual(held.release(-1, 120 + HELD_PATIENCE, dead), [plan]);
  const small = new HeldPlans(HELD_PATIENCE, 3);
  for (let at = 0; at < 5; at += 1)
    small.hold(at, { ...kill, victim: at + 1 }, plan);
  assert.equal(small.size, 3);
  const everyone = {
    ...dead,
    units: dead.units.map((unit) => ({ ...unit, dead: true })),
  };
  assert.equal(small.release(4, 4, everyone).length, 3, "the newest are kept");
});

test("sounds are planned before the art has loaded", () => {
  // Slot 2 is a Worker: a Queen's death is announced by `queenKill`, not by its `kill`.
  const view = withUnit(openingView(), 2, { dead: true });
  const plan = planEvent(
    { type: "kill", victim: 2, killer: 3 },
    view,
    -1,
    NO_ART,
  );
  assert.deepEqual(sounds(plan), ["kill"]);
  assert.equal(bodyLift(view.units[2], NO_ART), 0);
});

test("flaps are reported once per unit and step, and never for the dead", () => {
  const ledger = new EventLedger();
  let view = withUnit(openingView(), 0, { flapped: true });
  view = withUnit(view, 2, { flapped: true, dead: true });
  view = withUnit(view, 4, { flapped: true });
  view = { ...view, step: 12 };
  assert.deepEqual(ledger.freshFlaps(view), [0, 4]);
  assert.deepEqual(ledger.freshFlaps(view), []);
  assert.deepEqual(ledger.freshFlaps({ ...view, step: 13 }), [0, 4]);
});

test("a new round forgets the old one and old ticks are dropped", () => {
  const ledger = new EventLedger(10);
  const kill: GameEvent = { type: "kill", victim: 1, killer: 3 };
  for (let at = 1; at <= 60; at += 1)
    assert.equal(heard(ledger, tick(at, [kill])).length, 1);
  assert.ok(ledger.size <= 41, `kept ${ledger.size}`);
  assert.equal(heard(ledger, tick(55, [kill])).length, 0);
  // Far behind the newest tick: a new round, where tick 1 happens again.
  assert.equal(heard(ledger, tick(1, [kill])).length, 1);
  assert.equal(ledger.size, 1);
  assert.equal(heard(ledger, tick(2, [kill])).length, 1);
  // Flaps count on the round's step, apart from the events' clock.
  const flapped = withUnit(openingView({ step: 9000 }), 0, { flapped: true });
  assert.deepEqual(ledger.freshFlaps(flapped), [0]);
  assert.deepEqual(ledger.freshFlaps(flapped), []);
  assert.equal(heard(ledger, tick(3, [kill])).length, 1, "not a new round");
  ledger.clear();
  assert.equal(ledger.size, 0);
  assert.deepEqual(ledger.freshFlaps(flapped), [0]);
});

test("a victory fires once a round, however often a rollback feeds it", () => {
  const ledger = new EventLedger();
  const won: GameEvent = { type: "victory", team: 1, kind: "military" };
  assert.equal(heard(ledger, tick(900, [won])).length, 1);
  assert.equal(heard(ledger, tick(900, [won])).length, 0);
  assert.equal(
    heard(ledger, tick(903, [won])).length,
    0,
    "the same win on a later tick after a rollback",
  );
  assert.equal(
    heard(ledger, tick(903, [{ type: "victory", team: 0, kind: "snail" }]))
      .length,
    1,
    "a different outcome is news",
  );
  ledger.clear();
  assert.equal(ledger.size, 0);
  assert.equal(
    heard(ledger, tick(40, [won])).length,
    1,
    "a new round can be won the same way",
  );
});

test("a re-fed step with sword events plays them once", () => {
  const ledger = new EventLedger();
  const events: GameEvent[] = [
    { type: "attack", slot: 0 },
    { type: "glance", a: 0, b: 3, x: 105, y: 91 },
    { type: "stomped", slot: 1, by: 4, x: 210, y: 130 },
    { type: "bounce", a: 0, b: 3, x: 300, y: 40 },
    { type: "gateOffer", slot: 1, gate: 0 },
    { type: "gateLock", slot: 1, gate: 0 },
    { type: "gateUse", slot: 1, gate: 0, kind: "warrior", x: 10, y: 20 },
    { type: "depositStart", slot: 1, team: 0, hole: 2 },
    { type: "snailCatch", victim: 4, rider: 1 },
    { type: "respawn", slot: 0, egg: 1 },
  ];
  assert.deepEqual(heard(ledger, tick(231, events)), events);
  assert.deepEqual(heard(ledger, tick(231, events)), [], "the same tick again");
  assert.deepEqual(
    heard(
      ledger,
      tick(
        231,
        events.map((event) => ({ ...event })),
      ),
    ),
    [],
    "re-simulated to the same outcome",
  );
  const moved: GameEvent = { type: "glance", a: 0, b: 3, x: 106, y: 91 };
  assert.deepEqual(
    heard(
      ledger,
      tick(
        231,
        events.map((event, index) => (index === 1 ? moved : event)),
      ),
    ),
    [],
    "a rollback that moved the clash by a pixel is the same clash",
  );
  const more: GameEvent = { type: "glance", a: 1, b: 4, x: 106, y: 91 };
  assert.deepEqual(
    heard(ledger, tick(231, [...events, more])),
    [more],
    "a rollback that added a clash shows the new one only",
  );
});

test("a rollback that inserts or removes an earlier event in a tick does not re-fire the later ones", () => {
  const ledger = new EventLedger();
  const dust: GameEvent = { type: "stomped", slot: 1, by: 4, x: 210, y: 130 };
  const clash: GameEvent = { type: "glance", a: 0, b: 3, x: 105, y: 91 };
  const flap: GameEvent = { type: "attack", slot: 2 };
  assert.deepEqual(heard(ledger, tick(120, [dust, clash])), [dust, clash]);
  assert.deepEqual(
    heard(ledger, tick(120, [flap, dust, clash])),
    [flap],
    "one inserted before them",
  );
  assert.deepEqual(heard(ledger, tick(120, [clash])), [], "one removed");
  assert.deepEqual(
    heard(ledger, tick(120, [clash, clash])),
    [clash],
    "the same thing twice in a tick is two events",
  );
  assert.deepEqual(heard(ledger, tick(120, [clash, flap, clash])), []);
  assert.equal(eventKey(120, 1, clash), "120:glance,0,3#1");
  assert.deepEqual(
    ledger.fresh([tick(120, [flap, clash, dust, clash, clash])]),
    [{ tick: 120, index: 4, event: clash }],
    "the index is still its place in the list",
  );
});

test("a kill a rollback moves to another tick or credits to another killer is one held sound", () => {
  const held = new HeldPlans();
  const kill: GameEvent = { type: "kill", victim: 2, killer: 3 };
  const credited: GameEvent = { type: "kill", victim: 2, killer: 5 };
  const dead = withUnit(openingView(), 2, { dead: true });
  const plan = (volume: number): Plan => ({
    effects: [],
    sounds: [{ name: "kill", volume, pan: 0 }],
    shake: 0,
  });
  held.hold(120, kill, plan(1));
  held.hold(123, kill, plan(0.5));
  assert.equal(held.size, 1);
  held.hold(123, credited, plan(0.25));
  assert.equal(held.size, 1);
  assert.deepEqual(held.release(123, 123, dead), [plan(0.25)], "the newest");
  assert.deepEqual(held.release(126, 126, dead), []);
  const other: GameEvent = { type: "kill", victim: 4, killer: 3 };
  const queen: GameEvent = {
    type: "queenKill",
    victim: 0,
    killer: 3,
    eggsLeft: 1,
  };
  held.hold(120, kill, plan(1));
  held.hold(120, other, plan(1));
  held.hold(120, queen, plan(1));
  assert.equal(held.size, 3, "other deaths are their own");
  assert.equal(loudIdentity(kill), "kill:2");
  assert.equal(loudIdentity(queen), "queenKill:0");
  assert.equal(
    loudIdentity({ type: "victory", team: 1, kind: "snail" }),
    "won:1,snail",
  );
  assert.equal(loudIdentity({ type: "attack", slot: 2 }), "attack,2");
});

test("a tick fed again without a held kill takes it back before it is confirmed", () => {
  const held = new HeldPlans();
  const kill: GameEvent = { type: "kill", victim: 2, killer: 3 };
  const other: GameEvent = { type: "kill", victim: 4, killer: 3 };
  const dead = withUnit(withUnit(openingView(), 2, { dead: true }), 4, {
    dead: true,
  });
  const plan: Plan = {
    effects: [],
    sounds: [{ name: "kill", volume: 1, pan: 0 }],
    shake: 0,
  };
  held.hold(120, kill, plan);
  held.hold(123, other, plan);
  held.retract(120, [{ type: "berryRegrow" }]);
  assert.equal(held.size, 1, "the kill at 120 is gone");
  held.retract(123, [{ type: "attack", slot: 1 }, { ...other }]);
  assert.equal(held.size, 1, "the same kill again, beside a new event");
  held.retract(126, []);
  assert.deepEqual(held.release(126, 126, dead), [plan], "another tick's");
});
