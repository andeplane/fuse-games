import test from "node:test";
import assert from "node:assert/strict";
import { FakeMesh } from "./fixtures/fake-mesh.js";

test("party status exposes applied seats and requires a linked, visible display", () => {
  const mesh = new FakeMesh("host");
  const host = mesh.join("host");
  const guest = mesh.join("guest");
  assert.equal(guest.partyStage, "waiting");
  assert.deepEqual(guest.partyStatus().seats, []);
  assert.equal(guest.confirmedFrame(), undefined);
  mesh.run(300);
  assert.equal(host.partyStatus("missing").displayReady, false);
  assert.equal(host.partyStatus("host").displayReady, true);

  assert.ok(host.command({ type: "join", name: "Host", slot: 2 }));
  assert.ok(guest.command({ type: "join", name: "Guest", slot: 1 }));
  assert.deepEqual(
    host.partyStatus().seats,
    [],
    "pending joins have no seat yet",
  );
  mesh.run(3000);

  const status = host.partyStatus("guest");
  assert.equal(status.stage, "lobby");
  assert.equal(status.displayReady, true);
  assert.deepEqual(
    status.seats.map(({ id, slot, connected }) => [id, slot, connected]),
    [
      ["host", 2, true],
      ["guest", 1, true],
    ],
  );
  // The guest installed a checkpoint in peer ID order. Compare seats by slot.
  const bySlot = (a: { slot: number }, b: { slot: number }) => a.slot - b.slot;
  assert.deepEqual(
    guest.partyStatus().seats.sort(bySlot),
    [...status.seats].sort(bySlot),
  );
  mesh.setHidden("guest", true);
  mesh.run(300);
  assert.equal(host.partyStatus("guest").displayReady, false);
  assert.equal(status.displayReady, true, "earlier status stays detached");
  mesh.setHidden("guest", false);
  mesh.run(3000);
  assert.equal(host.partyStatus("guest").displayReady, true);
});
