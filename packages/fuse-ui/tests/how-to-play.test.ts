import assert from "node:assert/strict";
import { test } from "node:test";
import { createHowToPlay, createLandingCard } from "fuse-ui";
import { page } from "./dom-fixture.js";

test("instructions render safe key/action pairs, touch gestures and rules in reading order", () => {
  const { document } = page();
  const help = createHowToPlay({
    document,
    goal: "Reach the exit",
    controls: [{ keys: "Ctrl + X", action: "<script>Fire</script>" }],
    touchControls: [{ keys: "Fire pad", action: "Hold to fire" }],
    rules: ["Reload before firing again"],
  });
  assert.equal(help.querySelector("kbd")?.textContent, "Ctrl + X");
  assert.equal(help.querySelector("script"), null);
  assert.deepEqual(
    [...help.querySelectorAll("dd")].map((n) => n.textContent),
    ["<script>Fire</script>", "Hold to fire"],
  );
  assert.equal(
    help.querySelector("li")?.textContent,
    "Reload before firing again",
  );
});

test("touch puts gestures immediately after the goal and keeps desktop bindings before rules", () => {
  const { document } = page();
  const help = createHowToPlay({
    document,
    touchFirst: true,
    goal: "Cross the finish line",
    controlsTitle: "Keyboard",
    controls: [{ keys: "A", action: "Turn left" }],
    touchControls: [{ keys: "Swipe", action: "Turn" }],
    rules: ["Stay on the track"],
  });
  assert.deepEqual(
    [...help.querySelectorAll("p, h3, dt, li")].map((n) => n.textContent),
    [
      "Cross the finish line",
      "Touch controls",
      "Swipe",
      "Keyboard",
      "A",
      "How it works",
      "Stay on the track",
    ],
  );
  assert.equal(help.querySelector("kbd")?.textContent, "A");
});

test("a combined pointer guide has one section on touch devices", () => {
  const { document } = page();
  const help = createHowToPlay({
    document,
    touchFirst: true,
    goal: "Explore the town",
    controlsTitle: "Mouse & touch",
    keycaps: false,
    controls: [{ keys: "Click / tap", action: "Visit a building" }],
  });
  assert.equal(help.querySelectorAll("h3").length, 1);
  assert.equal(help.querySelector("h3")?.textContent, "Mouse & touch");
  assert.equal(help.querySelector("kbd"), null);
});

test("landing forwards structured instructions and refreshes configurable keys on each opening", () => {
  const { document } = page();
  let key = "Ctrl";
  const card = createLandingCard({
    document,
    title: "Game",
    tagline: "A tagline",
    onCreate() {},
    valid: () => false,
    onJoin() {},
    howToPlay: () => ({
      goal: "Reach the exit",
      controls: [{ keys: key, action: "Fire" }],
    }),
  });
  document.body.append(card.element);
  card.menu.dialog.showModal = () => {
    card.menu.dialog.open = true;
  };
  const how = [...card.element.querySelectorAll("button")].find(
    (n) => n.textContent === "How to play",
  )!;
  how.click();
  assert.equal(card.menu.help.querySelector("kbd")?.textContent, "Ctrl");
  card.menu.dialog.open = false;
  key = "Option";
  how.click();
  assert.equal(card.menu.help.querySelector("kbd")?.textContent, "Option");
  assert.equal(card.menu.help.textContent?.includes("A tagline"), false);
});
