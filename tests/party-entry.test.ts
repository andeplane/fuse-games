import assert from "node:assert/strict";
import test from "node:test";
import { event, page } from "../packages/fuse-ui/tests/dom-fixture.js";
import { createPartyEntry } from "../site/party/entry.js";

function mount(options: {
  host?: boolean;
  display?: boolean;
  name?: string;
  code?: string;
}) {
  const { document, window } = page();
  const root = document.body;
  const submissions: string[][] = [];
  let backs = 0;
  const entry = createPartyEntry(root, {
    host: false,
    display: false,
    name: "",
    code: "",
    ...options,
    back: () => backs++,
    submit: (name, code) => submissions.push([name, code]),
  });
  const form = root.querySelector("form")!;
  const submit = () => {
    const sent = event(window, "submit");
    form.dispatchEvent(sent);
    assert.ok(sent.defaultPrevented);
  };
  return {
    entry,
    submit,
    submissions,
    form,
    backs: () => backs,
    name: form.querySelector<HTMLInputElement>("[data-party-name]"),
    code: form.querySelector<HTMLInputElement>("[data-party-code]"),
    action: form.querySelector<HTMLButtonElement>(
      ".fui-page-head [data-party-submit]",
    )!,
    escape: () =>
      document.dispatchEvent(event(window, "keydown", { key: "Escape" })),
    edit: (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(event(window, "input"));
    },
  };
}

test("Party host confirms a valid player name and creates without a room code", () => {
  const ui = mount({ host: true, name: "  ", code: "IGNORE" });
  assert.equal(ui.code, null);
  assert.equal(ui.action.type, "submit");
  ui.submit();
  assert.deepEqual(ui.submissions, []);
  assert.equal(ui.name!.getAttribute("aria-invalid"), "true");
  ui.edit(ui.name!, "  Åse 🎮  ");
  assert.equal(ui.name!.hasAttribute("aria-invalid"), false);
  ui.submit();
  assert.deepEqual(ui.submissions, [["Åse 🎮", ""]]);
});

test("Party join validates codes inline, normalizes case and blocks duplicate submits while busy", () => {
  const ui = mount({ name: "Erik", code: "bad!" });
  ui.submit();
  assert.equal(ui.code!.getAttribute("aria-invalid"), "true");
  assert.match(
    ui.form.querySelector('[role="alert"]:not([hidden])')!.textContent!,
    /six/,
  );
  ui.edit(ui.code!, " ab12xy ");
  ui.entry.busy(true);
  assert.ok(ui.action.disabled && ui.name!.disabled && ui.code!.disabled);
  ui.submit();
  assert.deepEqual(ui.submissions, []);
  ui.entry.busy(false);
  assert.equal(ui.action.disabled, false);
  ui.submit();
  assert.deepEqual(ui.submissions, [["Erik", "AB12XY"]]);
  ui.escape();
  assert.equal(ui.backs(), 1);
  ui.entry.destroy();
  assert.equal(ui.form.isConnected, false);
  ui.escape();
  ui.submit();
  assert.equal(ui.backs(), 1);
  assert.equal(ui.submissions.length, 1);
});

test("Shared TV never claims a seat or auto-submits remembered player details", () => {
  const ui = mount({ display: true, name: "Erik", code: "a1b2c3" });
  assert.equal(ui.name, null);
  assert.equal(ui.code!.value, "A1B2C3");
  assert.deepEqual(ui.submissions, []);
  ui.submit();
  assert.deepEqual(ui.submissions, [["", "A1B2C3"]]);
});
