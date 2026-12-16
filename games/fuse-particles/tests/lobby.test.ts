import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "linkedom";
import type { Frame, RoomCommand, RuntimeDependencies } from "fuse-netcode";
import { createFuseParticlesLobby } from "../src/app/lobby.js";
import { FuseParticlesRuntime } from "../src/app/runtime.js";
import {
  DEFAULT_SETTINGS,
  type FuseParticlesSettings,
  type FuseParticlesView,
} from "../src/game/index.js";
import type { BattleState } from "../src/game/simulation.js";

type Command = RoomCommand<FuseParticlesSettings>;
type OnlineRoom = NonNullable<
  Parameters<typeof createFuseParticlesLobby>[0]["online"]
>;

function screen(
  command: (command: Command) => boolean,
  online?: (document: Document) => OnlineRoom,
) {
  const { document } = parseHTML("<!doctype html><html><body></body></html>");
  const element = document.createElement("section");
  document.body.append(element);
  const rendered: BattleState[] = [];
  const lobby = createFuseParticlesLobby({
    element,
    mainMenuHref: "/fuseparticles/",
    status: document.createElement("p"),
    settings: DEFAULT_SETTINGS,
    teamColors: ["#68f0cd", "#ff8e73", "#91beff", "#dca9ff"],
    preview: {
      element: document.createElement("canvas"),
      render: (battle) => rendered.push(battle),
    },
    command,
    now: () => 0,
    online: online?.(document),
  });
  return {
    ...lobby,
    element,
    rendered,
    start: element.querySelector<HTMLButtonElement>(".fuseParticles-start")!,
    choice: element.querySelector<HTMLSelectElement>(".fp-map-label select")!,
    regenerate: [...element.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "New map",
    )!,
  };
}

function checkSoloSetup(ui: ReturnType<typeof screen>) {
  assert.ok(ui.element.classList.contains("fui-room-configuration"));
  assert.equal(
    ui.start
      .closest(".fui-room-head")
      ?.querySelector("a")
      ?.getAttribute("href"),
    "/fuseparticles/",
  );
  assert.equal(ui.element.querySelector(".fui-room-configure"), null);
  assert.equal(ui.element.querySelector(".fui-room-open-slot"), null);
  assert.equal(ui.element.querySelector(".fui-room-code"), null);
  const controls = ui.element.querySelector(".fp-solo-setup")!;
  assert.equal(controls.closest(".fui-roster"), null);
  assert.ok(controls.closest(".fui-room-seats"));
  assert.equal(controls.querySelector("legend")?.textContent, "AI opponents");
  const counts = [
    ...controls.querySelectorAll<HTMLButtonElement>("fieldset button"),
  ];
  assert.deepEqual(
    counts.map((button) => button.textContent),
    ["1", "2", "3"],
  );
  assert.equal(counts[0]?.getAttribute("aria-pressed"), "true");
  const visibleCores = () =>
    [...ui.element.querySelectorAll(".fp-solo-cores li:not([hidden])")].map(
      (label) => label.textContent,
    );
  assert.deepEqual(visibleCores(), ["You", "AI 1"]);
  assert.equal(ui.rendered.at(-1)?.cores.length, 2);
  return { counts, visibleCores };
}
test("solo previews one to three AI cores and starts with the chosen roster", () => {
  let now = 0;
  let runTick: (() => void) | undefined;
  let nextToken = 0;
  const dependencies: RuntimeDependencies = {
    now: () => now,
    hidden: () => false,
    token: () => `match-${++nextToken}`,
    generation: () => 1,
    schedule: (callback) => {
      runTick = callback;
      return () => (runTick = undefined);
    },
    onVisibilityChange: () => () => {},
  };
  const ui = screen((command) => runtime.command(command));
  const runtime = new FuseParticlesRuntime(
    "SOLO",
    DEFAULT_SETTINGS,
    {
      state: (frame, settings) => ui.update(frame, settings, "solo", true),
      ready: () => {},
      status: () => {},
      event: () => {},
    },
    { autoStartSolo: false, dependencies },
  );
  const advanceTo = (phase: "lobby" | "running") => {
    for (
      let pass = 0;
      pass < 20 && runtime.roomState()?.stage !== phase;
      pass++
    ) {
      now += 30;
      runTick?.();
    }
    assert.equal(runtime.roomState()?.stage, phase);
  };
  runtime.start();
  try {
    const { counts, visibleCores } = checkSoloSetup(ui);

    counts[1]!.click();
    assert.equal(ui.rendered.at(-1)?.cores.length, 3);
    counts[2]!.click();
    assert.deepEqual(visibleCores(), ["You", "AI 1", "AI 2", "AI 3"]);
    assert.equal(ui.rendered.at(-1)?.cores.length, 4);
    assert.equal(ui.start.disabled, false);
    ui.start.click();
    advanceTo("running");
    assert.deepEqual(
      runtime.roomState()?.fighters.map(({ bot }) => bot),
      [false, true, true, true],
    );

    assert.equal(runtime.command({ type: "action", action: "lobby" }), true);
    advanceTo("lobby");
    assert.equal(counts[2]?.getAttribute("aria-pressed"), "true");
    counts[0]!.click();
    assert.equal(ui.rendered.at(-1)?.cores.length, 2);
    ui.start.click();
    advanceTo("running");
    assert.deepEqual(
      runtime.roomState()?.fighters.map(({ bot }) => bot),
      [false, true],
    );
  } finally {
    ui.dispose();
    runtime.stop();
  }
});

test("online still shows seat and map columns and keeps map and TV choices with the host", () => {
  const frame: Frame<FuseParticlesView> = {
    tick: 0,
    logTick: 0,
    phase: "lobby",
    round: 1,
    matchId: "match",
    managerId: "host",
    fighters: [],
    battle: null,
    players: ["host", "guest"].map((id, slot) => ({
      id,
      name: id,
      slot,
      bot: false,
      connected: true,
      avatarId: "robot",
    })),
  };
  const stored: boolean[] = [];
  const online = (display: boolean) => (document: Document) => ({
    display,
    join: document.createElement("form"),
    invite: document.createElement("aside"),
    playerName: () => undefined,
    openTv: () => {},
    rememberTv: (enabled: boolean) => stored.push(enabled),
  });
  const sent: Command[] = [];
  const host = screen((command) => {
    sent.push(command);
    return true;
  }, online(false));
  host.update(frame, DEFAULT_SETTINGS, "host", true);
  assert.equal(
    host.element.querySelectorAll(".fui-room-invitation .fui-room-open-slot")
      .length,
    4,
  );
  assert.ok(
    host.element.querySelector(".fui-room-configuration-content .fp-map-panel"),
  );
  assert.equal(host.element.querySelector(".fp-solo-setup"), null);
  assert.equal(host.start.disabled, false);
  assert.equal(host.choice.disabled, false);
  const tv = host.element.querySelector<HTMLInputElement>(
    ".fui-room-extra input",
  )!;
  tv.checked = true;
  tv.onchange?.(new Event("change"));
  host.choice.querySelector<HTMLOptionElement>(
    'option[value="maze"]',
  )!.selected = true;
  host.choice.onchange?.(new Event("change"));
  host.regenerate.click();
  assert.deepEqual(stored, [true]);
  assert.deepEqual(sent.at(-1), {
    type: "settings",
    settings: { map: "maze", display: true, seed: DEFAULT_SETTINGS.seed + 1 },
  });

  for (const [id, display] of [
    ["guest", false],
    ["tv", true],
  ] as const) {
    const viewer = screen(
      () => assert.fail("only the host may change the setup"),
      online(display),
    );
    viewer.update(
      frame,
      { ...DEFAULT_SETTINGS, map: "maze", display: true },
      id,
      false,
    );
    assert.equal(viewer.choice.value, "maze");
    assert.equal(viewer.choice.disabled, true);
    assert.equal(viewer.regenerate.hidden, true);
    assert.equal(viewer.start.hidden, true);
    assert.equal(
      viewer.element.querySelector<HTMLElement>(".fui-room-extra")?.hidden,
      true,
    );
    viewer.dispose();
  }
  host.dispose();
});
