import assert from "node:assert/strict";
import test from "node:test";
import { createNameEntry } from "fuse-ui";
import {
  MAX_LOGGED_NAME_UNITS,
  seatRiderName,
} from "../src/engine/rider-name.js";
import {
  createDialogRegistry,
  type RoomDialogId,
} from "../src/online/dialogs/registry.js";
import { createNameDialog } from "../src/online/dialogs/rider-name.js";
import { riderDom } from "./fixtures/rider-dom.js";

test("a guest replaces the selected seat name, but an account name is read-only on reopen", (t) => {
  riderDom(t);
  const dialogs = createDialogRegistry<RoomDialogId>();
  let account: string | undefined;
  const submissions: string[] = [];
  const name = createNameDialog(dialogs, {
    current: () => "Rider 2",
    fixed: () => account,
    chosen: (value) => submissions.push(value),
    entry: (options) =>
      createNameEntry({
        ...options,
        maxLength: MAX_LOGGED_NAME_UNITS,
        normalize: (raw) => seatRiderName(raw) ?? "",
      }),
  });
  document.body.append(name.element);
  name.open();
  const input = name.element.querySelector("input")!;
  assert.equal(input.value, "Rider 2");
  assert.deepEqual(
    [input.selectionStart, input.selectionEnd],
    [0, input.value.length],
  );
  const submit = () =>
    name.element
      .querySelector<HTMLButtonElement>("button[type=submit]")!
      .click();
  input.value = "   ";
  submit();
  assert.equal(dialogs.current(), "riderName");
  assert.equal(input.getAttribute("aria-invalid"), "true");
  input.value = "  Pilot  ";
  submit();
  assert.deepEqual(submissions, ["Pilot"]);
  assert.equal(dialogs.current(), undefined);
  account = "Ada";
  name.open();
  const locked = name.element.querySelector("input")!;
  assert.equal(locked.value, "Ada");
  assert.ok(locked.readOnly);
  assert.match(
    name.element.querySelector(".name-account")!.textContent!,
    /MY GAMES/,
  );
  dialogs.close();
});
