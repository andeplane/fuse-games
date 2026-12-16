import {
  initializeSession,
  roomConnection,
  showInvitation,
  type SessionFrame,
  type SessionSettings,
  type SessionRuntime,
  type SessionReports,
} from "./playground-connection.js";
import { mountPlayground, el, setText } from "./playground-layout.js";
import { createTopPanel, mountMenu } from "./playground-menu.js";
import { bindPlayerInput } from "./playground-input.js";
import { validRoomCode } from "fuse-network-fe";
import { roomManager } from "fuse-netcode";
import { DEFAULT_TUNING, createWorld } from "../engine/world.js";
import { toView, type WorldView } from "../engine/view.js";
import type { ZoneKey } from "../engine/zones.js";
import { showHookRoundControls } from "./control-guide.js";
import { createPicture } from "./forward.js";
import { TUNING_BOUNDS, parseTuning } from "../engine/codec.js";
import type { ShowcaseHandle } from "../render/scene.js";
import { interpolate } from "../render/interpolation.js";
import { botsToRemove, chooseBots, removalInterrupts } from "./bot-count.js";

const layout = mountPlayground();
const {
  paintRoster,
  mouseHelp,
  KEYS_SHORT,
  KEYS_HELP,
  mapHelp,
  jumpMode,
  wireMode,
  bombMode,
  keyboardMode,
  zoneBoxes,
  followCam,
  powerMode,
  powerMask,
  powerInputs,
  showPowers,
  enablePowers,
  resetPowers,
  botCount,
  botLevel,
  botConfirm,
  host,
  status,
  start,
  reset,
  retry,
} = layout;
/** Bot seats the manager wants once the room is back in the lobby (removal waits for it). */
let botTarget: number | undefined;
let seatsNow: { id: string; slot: number; bot: boolean }[] = [];
/** A competitive round is under way, so removing bots asks first. */
let roundLive = false;
/** The lower count waiting on the confirm dialog. */
let pendingBots: number | undefined;
const query = new URLSearchParams(location.search),
  muted = query.has("mute");

const session = initializeSession(query);
const { assignment, party, preferences } = session;
let roomCode = assignment?.code ?? query.get("room")?.trim().toUpperCase(),
  display = assignment?.display ?? query.has("display"),
  selfId = "",
  creatorId = "",
  round = -1,
  restartRequested = false;
if (!roomCode || !validRoomCode(roomCode)) {
  roomCode = undefined;
  display = false;
}
let autoConnect = !!roomCode;
let connecting = false;
document.body.classList.toggle("display-only", display);

const panel = createTopPanel(preferences, muted, !!party);
const { effects, radio } = panel;
const tuning = el<HTMLFormElement>("tuning");
const experiment = el<HTMLSelectElement>("experiment");
experiment.add(new Option("Arena ricochets · gentle", "ricochet"));
experiment.add(new Option("Arena ricochets · surge", "surge"));
const rulesSelect = el<HTMLSelectElement>("rules");
const mapSelect = el<HTMLSelectElement>("map");
let contestPhase = "";
const descriptions = {
  movement: "Explore the arena with jump and grapple.",
  target:
    "Aim at the brass effigy on a lower ledge. Hold until impact; release to rearm. Knock it off!",
  ball: "Split the amber orb into seven hits. The outlined field contains balls only: it cannot hold you or your hook.",
  ricochet:
    "Gentle arena ricochets: split orbs into smaller, faster colors. Ledges and walls bounce them; the line above the spikes rebounds balls only. Colors are cosmetic; balls do not hurt keepers.",
  surge:
    "Surge: twice the horizontal speed and higher bounces. Seven hits clear the family (up to four small orbs). The bottom line rebounds balls only; keepers still fall. Colors are cosmetic.",
};
for (const [key, [min, max]] of Object.entries(TUNING_BOUNDS)) {
  const label = document.createElement("label");
  // `pull` is the rope's reel-in speed since hook-havok-10.
  label.textContent =
    key === "pull" ? "Reel" : key[0]!.toUpperCase() + key.slice(1);
  const input = document.createElement("input");
  input.type = "number";
  input.name = key;
  input.min = String(min);
  input.max = String(max);
  input.step = "1";
  input.value = String(DEFAULT_TUNING[key as keyof typeof DEFAULT_TUNING]);
  label.append(input);
  tuning.append(label);
}
const apply = document.createElement("button");
apply.textContent = "Apply and restart";
apply.disabled = true;
tuning.append(apply);

const connection = roomConnection(session, {
  get runtime() {
    return runtime;
  },
  get resultsHistory() {
    return resultsHistory;
  },
  get selfId() {
    return selfId;
  },
  get display() {
    return display;
  },
  restScene: () => restScene(),
  onCreator(id) {
    creatorId = id;
  },
});
let runtime: SessionRuntime | undefined,
  scene: ShowcaseHandle | undefined,
  latest = toView(createWorld()),
  graphicsReady = false,
  attempt = 0,
  disposed = false,
  roomAttempt = 0;
let resultsHistory: SessionReports | undefined;

let roomDeadline: ReturnType<typeof setTimeout> | undefined;

const {
  clear,
  bombAim,
  touch,
  keyboard,
  touchToggle,
  aimMode,
  paintBombButton,
  playScreen,
  modalInput,
  stopPlaytestInput,
  bindDesktop,
  resetExercise,
} = bindPlayerInput(layout, preferences, query, {
  get runtime() {
    return runtime;
  },
  get latest() {
    return latest;
  },
  get scene() {
    return scene;
  },
  get display() {
    return display;
  },
  get selfId() {
    return selfId;
  },
  get graphicsReady() {
    return graphicsReady;
  },
  shared: !!assignment?.shared,
  menuOpen: () => menu.isOpen(),
  refreshGuides,
});
/** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
const drawAhead = query.get("lead") !== "off",
  /** For latency measurements: `?probe` publishes where this device's keeper was last drawn. */
  probe = query.has("probe"),
  picture = createPicture();
/**
 * What to draw now: the newest folded room played forward to the clock (`createPicture`), or, when there is nothing
 * to lead with, the two newest frames blended a tick behind it.
 */
function sample(): WorldView {
  const timing = runtime?.frameTiming();
  if (!timing) return latest;
  const ahead =
    drawAhead && runtime
      ? picture(runtime, display ? "" : selfId, performance.now())
      : undefined;
  const drawn = ahead
    ? localView(ahead)
    : interpolate(
        timing.older && localView(timing.older),
        localView(timing.newer),
        timing.tick,
      );
  reportDrawnView(drawn);
  return drawn;
}
function reportDrawnView(drawn: WorldView) {
  if (probe)
    Reflect.set(window, "__hookHavokProbe", {
      at: performance.now(),
      x: drawn.x,
      feet: drawn.feet,
    });
}
function localView(view: WorldView): WorldView {
  const local = view.keepers.find((k) => k.id === selfId);
  return {
    ...(local?.body ?? view),
    keepers: view.keepers,
    hit: view.hit,
    contest: view.contest,
    powers: view.powers,
    pickups: view.pickups,
    pickupEvents: view.pickupEvents,
    shieldPops: view.shieldPops,
    bombs: view.bombs,
    blasts: view.blasts,
    knockouts: view.knockouts,
    // Arena-wide: the rising floor follows the room's contest clock.
    zones: view.zones,
    localId: local?.id,
  };
}
function hideRoom() {
  matchShell.reset();
  knockoutFeed.reset();
  menu.close();
  menu.update({ canLobby: false, canLeave: false });
  roundControls.update({ round: "ended", visible: false });
  connecting = false;
  document.body.classList.remove("arena-focused");
  playScreen.update(false);
  effects.pause();
  scene?.resetFeedback();
}
function resetRoomControls() {
  // A removal asked of this room must not land in the next one.
  botTarget = undefined;
  botConfirm.close();
  latest = toView(createWorld());
  paintRoster(latest, "");
  reset.disabled = true;
  apply.disabled = true;
  experiment.disabled = true;
  rulesSelect.disabled = true;
  mapSelect.disabled = true;
  jumpMode.disabled = wireMode.disabled = bombMode.disabled = true;
  enablePowers(false);
  for (const box of zoneBoxes) box.disabled = true;
  touch?.enable(false);
  el<HTMLButtonElement>("restart-room").disabled = true;
  el("invitation").hidden = true;
}
function closingReports(previous: SessionRuntime) {
  return {
    receipts: previous
      .historyReceipts()
      .flatMap((receipt) => [
        { tick: receipt.tick, result: { ...receipt.result, round: 1 } },
        receipt,
      ]),
    confirmedTick: previous.confirmedFrame()?.logTick ?? -1,
  };
}
function finishClose(previous: SessionRuntime, next: () => void) {
  if (runtime !== previous) {
    previous.stop();
    return;
  }
  stopRoom();
  next();
}
function stopRoom() {
  const previous = runtime,
    reports = resultsHistory;
  runtime = undefined;
  resultsHistory = undefined;
  hideRoom();
  roomAttempt++;
  clearTimeout(roomDeadline);
  clear();
  previous?.stop();
  reports?.dispose();
  resetRoomControls();
}
function closeRoom(next: () => void) {
  clear();
  const previous = runtime,
    reports = resultsHistory;
  if (!previous || !reports) {
    stopRoom();
    next();
    return;
  }
  reports.close(
    () => closingReports(previous),
    () => finishClose(previous, next),
  );
}
function fail(message: string) {
  stopRoom();
  if (party) return party.error(message);
  status.textContent = message;
  status.dataset.state = "error";
  start.disabled = !graphicsReady;
  start.textContent = "Retry connection";
  entrance?.show();
  entrance?.busy(false, graphicsReady);
}
// The Cup handoff also covers the arena. Leave the render loop asleep while
// peers exchange their first snapshots, without pausing the room clock.
const restScene = () =>
  scene?.setAwake(
    (!party || runtime?.partyStage === "running") &&
      !document.body.classList.contains("at-entrance") &&
      !document.body.classList.contains("in-room"),
  );
const entranceWatch = new MutationObserver(restScene);
entranceWatch.observe(document.body, {
  attributes: true,
  attributeFilter: ["class"],
});
async function graphics() {
  scene?.destroy();
  scene = undefined;
  graphicsReady = false;
  start.disabled = true;
  retry.hidden = true;
  entrance?.show();
  entrance?.busy(true, false);
  const token = ++attempt;
  const deadline = setTimeout(() => {
    if (token === attempt) {
      attempt++;
      scene?.destroy();
      scene = undefined;
      retry.hidden = false;
      fail("Graphics timed out. Retry graphics to try again.");
    }
  }, 15000);
  try {
    const { createShowcase } = await import("../render/scene.js");
    if (token !== attempt || disposed) return;
    scene = createShowcase(host, {
      phoneViewport: true,
      paused: false,
      idleOnly: false,
      atmosphere: atmosphere.checked,
      view: sample,
      debug: () => el<HTMLInputElement>("debug").checked,
      keyboardAim: () =>
        !display &&
        keyboard.mode === "keyboard" &&
        keyboard.aimSource === "keys"
          ? keyboard.aimDirection(performance.now())
          : undefined,
      bombAim,
      cue: (cue) => effects.cue(cue),
      ready() {
        if (token !== attempt) return;
        clearTimeout(deadline);
        graphicsReady = true;
        start.disabled = false;
        el<HTMLButtonElement>("join-room").disabled = false;
        el<HTMLButtonElement>("new-room").disabled = false;
        status.textContent = "Ready when you are.";
        status.dataset.state = "ready";
        start.textContent = roomCode ? "Enter room" : "Create room";
        entrance?.busy(false, true);
        if (autoConnect) {
          autoConnect = false;
          start.click();
        }
      },
      failed(message) {
        if (token !== attempt) return;
        clearTimeout(deadline);
        graphicsReady = false;
        attempt++;
        scene?.destroy();
        scene = undefined;
        retry.hidden = false;
        fail(message);
      },
      phase: (label) => (el("phase").textContent = label),
      time: () => {},
    });
    scene.setFollow(followCam.checked);
    restScene();
  } catch {
    clearTimeout(deadline);
    if (token === attempt) {
      retry.hidden = false;
      fail("Could not load the renderer.");
    }
  }
}

function writeTuning(settings: SessionSettings) {
  for (const key of Object.keys(TUNING_BOUNDS)) {
    const field = tuning.elements.namedItem(key) as HTMLInputElement;
    field.value = String(settings[key as keyof typeof settings]);
  }
}
function syncContest(c: SessionFrame["contest"]) {
  if (contestPhase !== c.phase) {
    contestPhase = c.phase;
    clear();
    // Preserve the final hit/exit transition when results arrive.
    if (c.phase !== "over") scene?.resetFeedback();
  }
}
function resetSettings() {
  experiment.value = DEFAULT_TUNING.experiment;
  rulesSelect.value = DEFAULT_TUNING.rules;
  mapSelect.value = DEFAULT_TUNING.map;
  jumpMode.value = DEFAULT_TUNING.jumpMode;
  wireMode.value = DEFAULT_TUNING.wire;
  bombMode.value = DEFAULT_TUNING.bomb;

  resetPowers();
  for (const box of zoneBoxes) box.checked = true;

  writeTuning(DEFAULT_TUNING);
}
function beginConnection() {
  stopRoom();
  connecting = true;
  entrance?.show();
  entrance?.busy(true, true);
  el<HTMLButtonElement>("new-room").disabled = true;
  round = -1;
  contestPhase = "";
  selfId = "";
  creatorId = "";
  resetSettings();
  effects.unlock();
  start.disabled = true;
  status.textContent = roomCode ? "Joining the belfry…" : "Opening your room…";
  status.dataset.state = "loading";
}
function syncRound(frame: SessionFrame, settings: SessionSettings) {
  if (round !== frame.round) {
    round = frame.round;

    writeTuning(settings);
    clear();
    scene?.resetFeedback();
  }
}
function syncFrame(frame: SessionFrame, settings: SessionSettings) {
  connection.observe(frame);
  latest = localView(frame);
  host.dataset.logTick = String(frame.logTick);
  const c = frame.contest;
  const localKeeper = frame.keepers.find((k) => k.id === selfId);
  const controllable =
    c.rules === "free" || (c.phase === "active" && !!localKeeper?.playing);
  syncContest(c);
  const local = frame.seats.find((s) => s.id === selfId),
    manager =
      !party &&
      !display &&
      (runtime?.creator || roomManager(frame.seats, creatorId) === selfId);
  syncRound(frame, settings);
  return { frame, settings, manager, local, localKeeper, controllable };
}
type FrameState = ReturnType<typeof syncFrame>;
function syncControls({ frame, controllable, local }: FrameState) {
  touch?.enable(
    !display &&
      touchToggle.checked &&
      frame.stage === "running" &&
      controllable &&
      !!local?.connected &&
      !modalInput.blocked() &&
      !menu.isOpen(),
  );
  // The whole screen while this keeper is in a running round at the arena (not its room, not its result).
  playScreen.update(
    !display &&
      frame.stage === "running" &&
      !!local?.connected &&
      !local.watcher &&
      matchShell.arenaVisible(),
  );
  paintBombButton(frame);
}
function syncBots({ frame, manager }: FrameState) {
  const c = frame.contest;
  seatsNow = frame.seats;
  roundLive = removalInterrupts(frame.stage, c);
  const botSeats = frame.seats.filter((s) => s.bot);
  if (botTarget !== undefined && manager && frame.stage === "lobby") {
    // Between rounds: remove bots from the last seat down, then start below.
    for (const id of botsToRemove(frame.seats, botTarget))
      runtime?.command({ type: "bot", action: "remove", id });
    botTarget = undefined;
  }
  if (botTarget === undefined)
    botCount.value = String(Math.min(4, botSeats.length));
  const free = 5 - frame.seats.filter((s) => !s.watcher).length;
  for (const option of botCount.options)
    option.disabled =
      Number(option.value) > botSeats.length + Math.max(0, free);
  botCount.disabled = botLevel.disabled = !manager;
}
function syncConnection(frame: SessionFrame, local: FrameState["local"]) {
  const c = frame.contest;
  connecting = false;
  el<HTMLButtonElement>("new-room").disabled = false;
  el<HTMLButtonElement>("join-room").disabled = false;
  clearTimeout(roomDeadline);
  status.dataset.state = display || local?.connected ? "playing" : "joining";
  setText(
    status,
    ["ball", "ricochet", "surge"].includes(frame.experiment) &&
      !frame.combat.balls.length
      ? "Field cleared. Restart the experiment to try again."
      : descriptions[frame.experiment],
  );
  reset.disabled = display || !local?.connected || c.rules !== "free";
  setText(
    reset,
    c.rules === "free" ? "Restart experiment" : "Reset disabled in rounds",
  );
}
function lockSettings(manager: boolean) {
  apply.disabled = !manager;
  experiment.disabled = !manager;
  rulesSelect.disabled = !manager;
  mapSelect.disabled = !manager;
  jumpMode.disabled = wireMode.disabled = bombMode.disabled = !manager;
  enablePowers(!!manager);
  for (const box of zoneBoxes) box.disabled = !manager;
  el<HTMLButtonElement>("restart-room").disabled = !manager;
}
function syncRunning({ frame, manager, local }: FrameState) {
  syncConnection(frame, local);
  lockSettings(manager);
  setText(start, display ? "Shared display connected" : "Room running");
  if (!display && !local)
    setText(
      status,
      frame.seats.length >= 5
        ? "This room has five keepers. Open the shared display to watch, or join another room."
        : "Joining the keepers…",
    );
}
function explainRules(c: SessionFrame["contest"], settings: SessionSettings) {
  setText(
    mapHelp,
    settings.map === "crossroads"
      ? "Crossroads · separated starts, outer climbs and a central grapple route. Changing arena restarts everyone."
      : settings.map === "spire"
        ? "Neon Spire · a 1.4× tower: solid walls and ceilings, pads, lifts, a low-gravity wing, lasers, an electrified floor and a 3× crown. Zone switches are in the Development workshop. Changing arena restarts everyone."
        : "Lantern Belfry · the original climbing course. Changing arena restarts everyone.",
  );
  setText(
    el("rules-help"),
    c.rules === "free"
      ? "Respawn freely and explore."
      : c.rules === "elimination"
        ? "A fall, a bomb or a hazard puts you out. Last keeper wins · 60-second limit."
        : "Hook hit +1 · bomb knockout +1 · pushing a rival into a hazard +1 · own bomb −1 more · fall or knockout −2 · respawn · highest score after 60 seconds · gains inside Neon Spire's crown count 3×. Props give no points. Last remaining entrant wins if others forfeit.",
  );
}
function syncTuning({ frame, settings }: FrameState) {
  const c = frame.contest;
  experiment.value = settings.experiment;
  rulesSelect.value = settings.rules;
  mapSelect.value = settings.map;
  jumpMode.value = settings.jumpMode;
  wireMode.value = settings.wire;
  bombMode.value = settings.bomb;
  showPowers(settings.powerUps);
  botLevel.value = settings.botLevel;
  for (const box of zoneBoxes)
    box.checked = settings[box.dataset.zone as ZoneKey] === "on";
  explainRules(c, settings);
}
function roundStatus({ frame, manager, localKeeper }: FrameState) {
  const c = frame.contest;
  const names = (ids: string[]) =>
    ids
      .map(
        (id) =>
          `P${(c.entries.find((e) => e.id === id)?.slot ?? 0) + 1} ${frame.keepers.find((k) => k.id === id)?.name ?? "Keeper"}`,
      )
      .join(" & ");

  if (c.rules === "free") return "";
  if (c.phase === "waiting")
    return "Waiting for a second keeper… invite a friend or add a bot.";
  if (c.phase === "countdown") return `Get ready · ${c.seconds}`;
  if (c.phase === "over")
    return `${c.winners.length ? `${names(c.winners)} ${c.winners.length > 1 ? "share the win" : "wins"}` : "Draw — no keepers remain"}. ${manager ? "Choose Play again in Results for another round." : "Waiting for the room manager to start another round."}`;
  return `${c.seconds}s remaining${!display && !localKeeper?.playing ? " · Watching until the next round" : ""}`;
}
function syncGuides(frame: SessionFrame, local: FrameState["local"]) {
  menu.update({
    canLobby: !display && !party,
    canLeave: !party,
    display,
    touch: touchToggle.checked,
    spectator: display || !local?.connected,
  });
  roundControls.update({
    round: frame.round,
    // The card belongs to the arena: over the room it would cover the seats.
    visible:
      frame.stage === "running" &&
      !matchShell.isOpen() &&
      showHookRoundControls(frame),
    display,
    touch: display || touchToggle.checked,
    spectator: !display && !local?.connected,
  });
}
function syncExperiment(frame: SessionFrame) {
  host.dataset.playerId = selfId;
  setText(el("experiment-help"), descriptions[frame.experiment]);
  setText(
    el("counter"),
    frame.experiment === "movement"
      ? `RETURNS ${latest.deaths}`
      : frame.experiment === "target"
        ? `HITS ${frame.combat.hits} · FALLS ${frame.combat.falls}`
        : `HITS ${frame.combat.hits}/7 · ORBS ${frame.combat.balls.length}`,
  );
}
function syncStatus({ frame, manager, local }: FrameState, code: string) {
  const c = frame.contest;
  host.dataset.contest = JSON.stringify(c);
  host.dataset.round = String(frame.round);
  paintRoster(frame, selfId);
  knockoutFeed.update(frame, frame.round);
  matchShell.update(
    frame,
    selfId,
    !!manager,
    display,
    frame.round,
    code,
    runtime?.creator ? selfId : roomManager(frame.seats, creatorId),
  );
  syncGuides(frame, local);
  syncExperiment(frame);
}
function roomFrames(code: string) {
  let started = false,
    roomShown = false,
    wasRunning = false,
    restarting = false;

  function enterArena() {
    // A room is entered through its room page; the shared display goes straight to the arena.
    if (!roomShown) {
      roomShown = true;
      document.body.classList.add("arena-focused");
      if (entrance) entrance.play(() => matchShell.open(!display));
      else matchShell.open(false);
    }
  }
  function syncLobby(state: FrameState) {
    const { frame, manager, local } = state;
    // The manager's START takes the room through its lobby and back: a seated keeper still on the room page
    // is taken into the arena with it. A changed setting restarts the round too, and leaves the room alone.
    if (frame.stage === "lobby" && wasRunning) restarting = true;
    if (frame.stage === "running") {
      if (restarting && !manager && local && !local.watcher)
        matchShell.open(false);
      restarting = false;
      wasRunning = true;
    }
    enterArena();
    if (restartRequested && frame.stage === "lobby") {
      started = false;
      restartRequested = false;
    }

    syncBots(state);
    if (manager && frame.stage === "lobby" && frame.seated && !started) {
      started = !!runtime?.command({ type: "action", action: "start" });
    }
  }
  return (frame: SessionFrame, settings: SessionSettings) => {
    const state = syncFrame(frame, settings);
    syncControls(state);
    syncLobby(state);
    if (frame.stage === "running") syncRunning(state);
    syncTuning(state);
    setText(el("round-status"), roundStatus(state));
    syncStatus(state, code);
  };
}
function watchConnection(token: number) {
  // The Cup waits for every player and the TV, and offers its own recovery
  // after 15 seconds. A slow device must not disconnect everyone else.
  if (!party)
    roomDeadline = setTimeout(() => {
      if (token === roomAttempt)
        fail("The room could not connect. Try entering again.");
    }, 15000);
}
function startRuntime(room: { code: string; token: string }, token: number) {
  if (!party) resultsHistory = connection.reports(room);
  runtime = connection.connect(room, {
    ready(id) {
      selfId = id;
    },
    event() {},
    status: (text) => {
      status.textContent = text;
      matchShell.say(text);
    },

    state: roomFrames(room.code),
    ended: () => fail("The room ended. You can start again."),
    kicked: () => fail("The room closed. You can start again."),
  });
  watchConnection(token);
  runtime.start();
  host.focus();
}
const enterRoom = async () => {
  if (connecting || !graphicsReady || disposed) return;

  beginConnection();
  const token = ++roomAttempt;
  try {
    const room =
      connection.previousRoom(roomCode, display) ?? (await connection.create());
    if (disposed || token !== roomAttempt || !graphicsReady) return;
    if (!party) {
      if (!roomCode) connection.save(room);
      roomCode = room.code;
      showInvitation(room, display);
    }
    startRuntime(room, token);
  } catch (error) {
    if (!disposed && token === roomAttempt)
      fail(
        error instanceof Error
          ? error.message
          : "Could not open a room. Try again.",
      );
  }
};

start.onclick = enterRoom;
el("new-room").onclick = () => {
  roomCode = undefined;
  display = false;
  document.body.classList.remove("display-only");
  void enterRoom();
};
el("join-room").onclick = () => {
  const code = el<HTMLInputElement>("room-code").value.trim().toUpperCase();
  if (!validRoomCode(code)) {
    status.textContent = "Enter a valid room code.";
    entrance?.joinError("Enter a valid room code from your friend's invite.");
    return;
  }
  entrance?.joinError("");
  roomCode = code;
  display = false;
  document.body.classList.remove("display-only");
  void enterRoom();
};
el("restart-room").onclick = () => {
  clear();
  restartRequested = !!runtime?.command({ type: "action", action: "lobby" });
};
el("leave-room").onclick = () => {
  closeRoom(() => {
    roomCode = undefined;
    display = false;
    const url = new URL(location.href);
    url.searchParams.delete("room");
    url.searchParams.delete("display");
    location.href = url.href;
  });
};
if (!party)
  el<HTMLAnchorElement>("home").onclick = (event) => {
    event.preventDefault();
    closeRoom(() => {
      location.href = el<HTMLAnchorElement>("home").href;
    });
  };
el("copy-invite").onclick = async () => {
  const field = el<HTMLInputElement>("invite-url");
  try {
    await navigator.clipboard.writeText(field.value);
    status.textContent = "Invite link copied.";
  } catch {
    field.focus();
    field.select();
    status.textContent = "Select and copy this invite link.";
  }
};

reset.onclick = resetExercise;
tuning.onsubmit = (e) => {
  e.preventDefault();
  const settings = parseTuning({
    ...Object.fromEntries(
      [...new FormData(tuning)].map(([k, v]) => [
        k,
        [
          "experiment",
          "rules",
          "map",
          "jumpMode",
          "wire",
          "bomb",
          "botLevel",
        ].includes(k)
          ? v
          : Number(v),
      ]),
    ),
    ...Object.fromEntries(
      zoneBoxes.map((box) => [box.dataset.zone, box.checked ? "on" : "off"]),
    ),
  });
  if (settings) {
    scene?.resetFeedback();
    clear();
    runtime?.command({ type: "settings", settings });
    host.focus();
  }
};
experiment.onchange = () => tuning.requestSubmit();
rulesSelect.onchange = () => tuning.requestSubmit();
mapSelect.onchange = () => tuning.requestSubmit();
jumpMode.onchange =
  wireMode.onchange =
  bombMode.onchange =
    () => tuning.requestSubmit();
botLevel.onchange = () => tuning.requestSubmit();
const seatedBots = () => seatsNow.filter((s) => s.bot).length;
/** Adding seats a bot at once; removing waits for the lobby, then restarts. */
const applyBots = (want: number) => {
  const choice = chooseBots(want, seatedBots());
  for (let n = 0; n < choice.add; n++)
    runtime?.command({ type: "bot", action: "add" });
  botTarget = choice.target;
  if (choice.lobby) {
    clear();
    restartRequested = !!runtime?.command({ type: "action", action: "lobby" });
    if (!restartRequested) botTarget = undefined;
  }
};
botCount.onchange = () => {
  const want = Number(botCount.value),
    have = seatedBots();
  if (want < have && roundLive) {
    // The lobby trip ends the round for everyone: ask first.
    pendingBots = want;
    el("bot-confirm-text").textContent =
      `Going down to ${want ? `${want} bot${want > 1 ? "s" : ""}` : "no bots"} ends this round for everyone: the room returns to the lobby, the last bot seats go, and a new round starts.`;
    clear();
    botConfirm.showModal();
    el("bot-confirm-cancel").focus();
    return;
  }
  applyBots(want);
  host.focus();
};
el("bot-confirm-yes").onclick = () => {
  const want = pendingBots;
  pendingBots = undefined;
  botConfirm.close();
  if (want !== undefined) applyBots(want);
};
/** Escape, Keep playing or leaving the room: the count stays as it is. */
const keepBots = () => {
  if (pendingBots === undefined) return;
  pendingBots = undefined;
  botCount.value = String(Math.min(4, seatedBots()));
};
el("bot-confirm-cancel").onclick = () => {
  keepBots();
  botConfirm.close();
};
botConfirm.addEventListener("close", () => {
  keepBots();
  host.focus();
});
powerMode.onchange = () => {
  // "Some" only names a mixed pool; the boxes change it.
  if (powerMode.value === "custom") return;
  powerMask.value = powerMode.value;
  tuning.requestSubmit();
};
for (const input of powerInputs)
  input.onchange = () => {
    powerMask.value = String(
      powerInputs.reduce(
        (mask, box) => (box.checked ? mask | Number(box.dataset.bit) : mask),
        0,
      ),
    );
    tuning.requestSubmit();
  };
for (const box of zoneBoxes) box.onchange = () => tuning.requestSubmit();
followCam.checked = preferences.getItem("hook-havok.follow") === "on";
followCam.onchange = () => {
  preferences.setItem("hook-havok.follow", followCam.checked ? "on" : "off");
  scene?.setFollow(followCam.checked);
};
const controlHelp = el("control-help");
function updateKeyboardHelp() {
  clear();
  keyboard.mode = keyboardMode.value === "keyboard" ? "keyboard" : "mouse";
  controlHelp.textContent =
    keyboard.mode === "keyboard"
      ? KEYS_SHORT
      : "Mouse aims · left click hooks · right click bombs · Space jumps · S / ↓ drops.";
  host.dataset.controls = keyboard.mode;
  document.querySelector(".desktop-help")!.textContent =
    keyboard.mode === "keyboard" ? KEYS_HELP : mouseHelp;
}
updateKeyboardHelp();
keyboardMode.onchange = () => {
  preferences.setItem("hook-havok.controls", keyboardMode.value);
  updateKeyboardHelp();
};
retry.onclick = () => void graphics();
const atmosphere = el<HTMLInputElement>("atmosphere");
const savedAtmosphere = preferences.getItem("hook-havok.atmosphere");
atmosphere.checked =
  savedAtmosphere === null
    ? !matchMedia("(prefers-reduced-motion: reduce)").matches
    : savedAtmosphere === "on";
atmosphere.onchange = () => {
  preferences.setItem(
    "hook-havok.atmosphere",
    atmosphere.checked ? "on" : "off",
  );
  scene?.setAtmosphere(atmosphere.checked);
};

bindDesktop();
window.addEventListener("blur", () => {
  effects.pause();
  radio.pause();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clear();
    effects.pause();
    radio.pause();
  }
});
window.addEventListener("pagehide", () => {
  modalInput.dispose();
  stopPlaytestInput();
  effects.destroy();
  radio.destroy();
  disposed = true;
  attempt++;
  roomAttempt++;
  stopRoom();
  touch?.destroy();
  scene?.destroy();
  entranceWatch.disconnect();
  entrance?.destroy();
  menu.dispose();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});

function menuInputChanged(open: boolean) {
  // Back to Game restores focus before the top bar's queued dialog close.
  // A second close must keep fresh input the focused arena has already taken.
  if (open || document.activeElement !== host) clear();
  // Both Back and Escape resume movement at the arena, whichever menu was open.
  const resume =
    !open &&
    !!runtime &&
    !display &&
    matchShell.arenaVisible() &&
    !modalInput.blocked();
  if (resume) host.focus({ preventScroll: true });
  const local = latest.keepers.find((keeper) => keeper.id === selfId);
  touch?.enable(
    resume &&
      touchToggle.checked &&
      (latest.contest.rules === "free" ||
        (latest.contest.phase === "active" && !!local?.playing)),
  );
}

function refreshGuides() {
  // Touch preferences can change between replicated frames.
  if (!graphicsReady) return;
  menu.update({
    canLobby: !!runtime && !display && !party,
    canLeave: !!runtime && !party,
    display,
    touch: touchToggle.checked,
  });
  roundControls.update({
    round,
    visible: !!runtime && !matchShell.isOpen() && showHookRoundControls(latest),
    display,
    touch: display || touchToggle.checked,
  });
}

const { matchShell, knockoutFeed, menu, roundControls, entrance } = mountMenu(
  layout,
  panel,
  { touchToggle, aimMode, atmosphere, controlHelp },
  {
    get runtime() {
      return runtime;
    },
    get display() {
      return display;
    },
    party: !!party,
    clear,
    refreshGuides,
    menuInputChanged,
    fresh() {
      roomCode = undefined;
      display = false;
      document.body.classList.remove("display-only");
      void enterRoom();
    },
  },
);
start.textContent = "Create room";
void graphics();
