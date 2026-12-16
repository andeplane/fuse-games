import assert from "node:assert/strict";
import test from "node:test";
import { createInviteCard, createNotice, showInvalidRoomPage } from "fuse-ui";
import { event, page } from "./dom-fixture.js";

test("a second copy result survives the first result's reset deadline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { document } = page();
  const link = "https://example.test/dice/?room=ABCD";
  const copied: string[] = [];
  const { copy } = createInviteCard({
    document,
    code: "ABCD",
    link,
    copy: async (value) => copied.push(value) === 1,
  });
  copy.click();
  await Promise.resolve();
  assert.equal(copy.textContent, "COPIED");
  t.mock.timers.tick(1300);
  copy.click();
  await Promise.resolve();
  assert.deepEqual(copied, [link, link]);
  assert.equal(copy.classList.contains("copied"), false);
  t.mock.timers.tick(1599);
  assert.equal(copy.textContent, "COPY FAILED");
  t.mock.timers.tick(1);
  assert.equal(copy.textContent, "COPY LINK");
});

test("a replacement error owns the full toast interval, even across repeated frames", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { document } = page();
  const notice = createNotice({ document, holdMs: 250 });
  notice.show("Joining");
  t.mock.timers.tick(200);
  notice.show("Room full", "error");
  t.mock.timers.tick(50);
  assert.equal(notice.element.textContent, "Room full");
  assert.equal(notice.element.getAttribute("aria-live"), "assertive");
  notice.show("Room full", "error");
  t.mock.timers.tick(200);
  assert.ok(notice.element.hidden);
  notice.show("Room full", "error");
  assert.ok(notice.element.hidden);
  notice.flash("Room full", "error");
  assert.equal(notice.element.hidden, false);
  notice.clear();
});

test("an invalid room replaces the old lobby and offers an Escape route back to the game", () => {
  const { document, window } = page();
  const app = document.createElement("div");
  app.textContent = "Stale roster";
  document.body.append(app);
  const bar = document.createElement("header");
  showInvalidRoomPage(app, bar, "/dice/");
  assert.equal(app.firstElementChild, bar);
  assert.doesNotMatch(app.textContent ?? "", /Stale roster/);
  assert.match(
    app.querySelector('[role="alert"]')?.textContent ?? "",
    /not a room code/,
  );
  const link = app.querySelector("a");
  assert.ok(link);
  assert.equal(link.getAttribute("href"), "/dice/");
  let clicks = 0;
  link.addEventListener("click", (e) => {
    e.preventDefault();
    clicks++;
  });
  const escape = event(window, "keydown", { key: "Escape" });
  document.dispatchEvent(escape);
  assert.ok(escape.defaultPrevented);
  assert.equal(clicks, 1);
  app.remove();
  document.dispatchEvent(event(window, "keydown", { key: "Escape" }));
  assert.equal(clicks, 1);
});
