import "fuse-ui/portal.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/results.css";
import "./style.css";
import "./presentation.css";

import { POWER_KINDS } from "../engine/view.js";
import { DEFAULT_TUNING } from "../engine/world.js";
import { ALL_POWERS } from "../engine/power-rules.js";
import { POWER_STYLE } from "../render/power-ups.js";
import { ZONE_KEYS, type ZoneKey } from "../engine/zones.js";
import { createRoster } from "./roster.js";

export function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
export function setText(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

const mouseHelp =
  "A / D or ← / → to move · Space to jump through ledges · S / ↓ to drop through (one press per ledge) · Mouse to aim · Hold left mouse to hook and pull · Hold right mouse to charge a bomb, release to throw · R to reset. Click the scene to focus.";
const KEYS_SHORT =
  "WASD aims · Space jumps · J or left click hooks · K or right click bombs · ↓ + Space drops.";
const KEYS_HELP =
  "A / D or ← / → to move · WASD / arrows aim in eight directions · Space to jump, twice for an air jump · Hold J to hook and reel in, or left click to hook where the mouse points · Steer to swing · Jump while hooked to leap off · Release to let go · Hold K (or right click) to charge a bomb, release to throw · ↓ + Space (or Shift+↓) to drop · R to reset. Click the scene to focus.";

function mountRules() {
  const rulesPanel = document.createElement("section");
  rulesPanel.className = "controls rules-controls";
  rulesPanel.innerHTML = `<label>Round rules <select id="rules" name="rules" form="tuning" disabled><option value="free">Free play</option><option value="elimination">Last keeper standing</option><option value="score">Hook score</option></select></label><span id="rules-help">Respawn freely and explore.</span><p id="round-status" role="status"></p>`;
  el("experiment").closest("section")!.after(rulesPanel);
  const mapLabel = document.createElement("label");
  mapLabel.innerHTML = `Arena <select id="map" name="map" form="tuning" disabled><option value="belfry">Lantern Belfry</option><option value="crossroads">Crossroads</option><option value="spire">Neon Spire</option></select>`;
  const mapHelp = document.createElement("span");
  mapHelp.id = "map-help";
  mapHelp.textContent = "Changing arena restarts the shared trial.";
  rulesPanel.prepend(mapLabel, mapHelp);
  const trials = document.createElement("section");
  trials.className = "controls experiment-controls";
  trials.innerHTML = `<label>Jump <select id="jump-mode" name="jumpMode" form="tuning" disabled><option value="single">Single jump</option><option value="double">Double jump</option></select></label><label>Tether <select id="wire-mode" name="wire" form="tuning" disabled><option value="tip">Hook tip only</option><option value="spiked">Spiked wire</option></select></label><label>Bombs <select id="bomb-mode" name="bomb" form="tuning" disabled><option value="off">Off</option><option value="fuse">Fuse · 1.5 s</option><option value="impact">Impact on a rival</option></select></label><label>Your controls <select id="keyboard-mode"><option value="keyboard">Keyboard · J hook / K bomb</option><option value="mouse">Mouse aim</option></select></label><span id="control-help">${KEYS_SHORT}</span>`;
  rulesPanel.after(trials);
  const trialHelp = document.createElement("span");
  trialHelp.textContent =
    "Jump / Tether / Bombs changes restart the shared trial. Double jump: one extra leap before landing. Spiked wire (default): the whole visible rope pops balls, retract included, and a pop ends the shot; rivals and the brass target still need the tip. Bombs: hold to charge (full at 0.6 s), release to throw; the blast knocks out every keeper in reach, you included. Impact goes off on touching a rival, or at the fuse.";
  trials.append(trialHelp);
  const jumpMode = el<HTMLSelectElement>("jump-mode"),
    wireMode = el<HTMLSelectElement>("wire-mode"),
    bombMode = el<HTMLSelectElement>("bomb-mode"),
    keyboardMode = el<HTMLSelectElement>("keyboard-mode");

  return {
    rulesPanel,
    mapHelp,
    trials,
    jumpMode,
    wireMode,
    bombMode,
    keyboardMode,
  };
}
function addPowers(trials: HTMLElement) {
  // 11D power-up pool: off, all five, or any mix. One hidden field carries the
  // validated bit mask to the settings form; the select and boxes only edit it.
  const powerLabel = document.createElement("label");
  powerLabel.innerHTML = `Power-ups <select id="power-ups" disabled><option value="${ALL_POWERS}">All five</option><option value="0">Off</option><option value="custom" disabled hidden>Some</option></select><input type="hidden" id="power-mask" name="powerUps" form="tuning" value="${DEFAULT_TUNING.powerUps}">`;
  const powerBoxes = document.createElement("span");
  powerBoxes.className = "power-pool";
  powerBoxes.setAttribute("role", "group");
  powerBoxes.setAttribute("aria-label", "Power-ups in the pool");
  for (const [i, kind] of POWER_KINDS.entries()) {
    const box = document.createElement("label");
    box.style.setProperty("--power-color", POWER_STYLE[kind].css);
    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = `power-${kind}`;
    input.dataset.bit = String(1 << i);
    input.disabled = true;
    box.append(input, ` ${POWER_STYLE[kind].name}`);
    powerBoxes.append(box);
  }
  const powerHelp = document.createElement("span");
  powerHelp.id = "power-help";
  powerHelp.textContent =
    "Pads show a random power-up from the pool and return 10 s after pickup with a new one. One at a time; a new pickup replaces yours. Triple jump: two air jumps for 8 s. Shield: survives one bomb blast, your own included (8 s, bombs only). Cluster bomb: your next 3 bombs split into 3 small bomblets when they land. Harpoon: for 8 s your hook pulls a hit rival in. Dash bump: for 8 s your air jump dashes along your aim and knocks rivals away. Shield and Cluster need bombs on. Changing the pool restarts everyone.";
  trials.append(powerLabel, powerBoxes, powerHelp);
  const powerMode = el<HTMLSelectElement>("power-ups"),
    powerMask = el<HTMLInputElement>("power-mask"),
    powerInputs = [...powerBoxes.querySelectorAll("input")];
  const somePowers = powerMode.querySelector<HTMLOptionElement>(
    'option[value="custom"]',
  )!;
  /** The room's pool last shown; boxes a manager clicks stay until it changes. */
  let shownPowers = -1;
  /** Show a pool without submitting it. */
  function showPowers(mask: number) {
    if (mask === shownPowers) return;
    shownPowers = mask;
    powerMask.value = String(mask);
    const mixed = mask !== 0 && mask !== ALL_POWERS;
    // "Some" only names a mixed pool; it is not a choice of its own.
    somePowers.hidden = !mixed;
    powerMode.value = mixed ? "custom" : String(mask);
    for (const input of powerInputs)
      input.checked = (mask & Number(input.dataset.bit)) !== 0;
  }
  function enablePowers(enabled: boolean) {
    powerMode.disabled = !enabled;
    for (const input of powerInputs) input.disabled = !enabled;
  }
  showPowers(DEFAULT_TUNING.powerUps);

  const resetPowers = () => {
    shownPowers = -1;
    showPowers(DEFAULT_TUNING.powerUps);
  };
  return {
    powerMode,
    powerMask,
    powerInputs,
    showPowers,
    enablePowers,
    resetPowers,
  };
}
function addBots(rulesPanel: HTMLElement) {
  // 11C: AI keepers. The count is seats (BOT entries); the level is a shared setting.
  const botLabel = document.createElement("label");
  botLabel.innerHTML = `Bots <select id="bot-count" disabled>${[0, 1, 2, 3, 4]
    .map((n) => `<option value="${n}">${n || "None"}</option>`)
    .join("")}</select>`;
  const levelLabel = document.createElement("label");
  levelLabel.innerHTML = `Bot level <select id="bot-level" name="botLevel" form="tuning" disabled><option value="easy">Easy</option><option value="normal">Normal</option><option value="hard">Hard</option></select>`;
  const botHelp = document.createElement("span");
  botHelp.id = "bot-help";
  botHelp.textContent =
    "Bots fill free seats and play on every device from the shared state. Adding one is instant; removing one or changing the level restarts the shared trial. Easy bots are slow to aim, notice bombs late and hesitate; hard ones rarely miss.";
  rulesPanel.append(botLabel, levelLabel, botHelp);
  const botCount = el<HTMLSelectElement>("bot-count"),
    botLevel = el<HTMLSelectElement>("bot-level");
  const botConfirm = document.createElement("dialog");
  botConfirm.id = "bot-confirm";
  botConfirm.setAttribute("aria-labelledby", "bot-confirm-title");
  botConfirm.innerHTML = `<p class="dialog-kicker">ROOM &amp; MATCH</p><h2 id="bot-confirm-title">End this round?</h2><p id="bot-confirm-text"></p><div class="dialog-choices"><button id="bot-confirm-cancel" type="button">Keep playing</button><button id="bot-confirm-yes" type="button">Remove and restart</button></div>`;
  document.body.append(botConfirm);

  return { botCount, botLevel, botConfirm };
}
function addZones(trials: HTMLElement) {
  // 12B: each zone is a shared setting; only Neon Spire has zones.
  const ZONE_LABELS: Record<ZoneKey, string> = {
    jumpPads: "Jump pads",
    lifts: "Lift beams",
    lowGravity: "Low-gravity wing",
    electricFloor: "Electrified floor",
    lasers: "Laser gates",
    bonusZone: "Crown 3× zone",
  };
  const zonePanel = document.createElement("section");
  zonePanel.id = "zone-controls";
  zonePanel.className = "controls experiment-controls";
  zonePanel.setAttribute("aria-label", "Neon Spire zones");
  zonePanel.innerHTML = `<strong>Neon Spire zones</strong>${ZONE_KEYS.map(
    (key) =>
      `<label><input type="checkbox" id="zone-${key}" data-zone="${key}" checked disabled> ${ZONE_LABELS[key]}</label>`,
  ).join(
    "",
  )}<span id="zone-help">Neon Spire only; a change restarts the shared trial. Pads launch 2.5× a jump · lift beams rise at 300 units/s · the right wing keeps 40% gravity · the floor and lasers knock you out, credited to a rival whose hook hit you in the last 2 s · in timed rounds the floor rises over the last 20 s · Hook score gains inside the crown count 3×.</span>`;
  trials.after(zonePanel);
  const zoneBoxes = ZONE_KEYS.map((key) => el<HTMLInputElement>(`zone-${key}`));
  const followLabel = document.createElement("label");
  followLabel.innerHTML = `<input id="follow-cam" type="checkbox"> Follow keepers`;
  followLabel.title =
    "Zoom to frame the living keepers on a large arena. Local display only.";
  trials.append(followLabel);
  const followCam = el<HTMLInputElement>("follow-cam");

  return { zoneBoxes, followCam };
}
export function mountPlayground() {
  document.querySelector("main")!.innerHTML =
    `<header><a id="home">← BACK TO THE PARTY</a><p class="eyebrow">HOOK HAVOK / SHARED SANDBOX</p><h1>Find your next foothold.</h1><p class="intro">A quiet belfry. Eight ledges. Up to five keepers.</p></header>
<section class="controls room-entry"><label>Your name <input id="keeper-name" maxlength="24" value="Lantern keeper"></label><label>Room code <input id="room-code" maxlength="6" placeholder="Invite code"></label><button id="join-room" disabled>Join room</button><button id="new-room" disabled>New room</button></section>
<section id="invitation" class="controls" hidden><label>Invite <input id="invite-url" readonly aria-label="Room invite link"></label><button id="copy-invite">Copy link</button><a id="display-link" target="_blank" rel="noopener">Open shared display</a><button id="restart-room" disabled>Restart shared trial</button><button id="leave-room">Leave room</button></section><p id="roster" aria-live="polite"></p>
<section class="controls experiment-controls"><label>Experiment <select id="experiment" name="experiment" form="tuning" disabled><option value="movement">Movement course</option><option value="target">Knockback target</option><option value="ball">Splitting ball</option></select></label><label><input id="touch-toggle" type="checkbox"> Touch controls</label><label id="aim-label" hidden>Aim <select id="aim-mode"><option value="eight">8 directions</option><option value="free">Free aim</option></select></label><span id="experiment-help">Explore the eight ledges with jump and grapple.</span></section>
<div class="play-surface"><section class="stage"><div id="scene" tabindex="0" aria-label="Hook Havok playground"></div><div class="stage-caption"><span id="phase">Preparing the belfry…</span><span id="counter">SOLO EXPERIMENT</span></div></section>
<section id="touch-deck" aria-label="Touch controls" hidden><div class="thumb-control move-control"><div class="thumb-pad" data-pad="move" aria-label="Move pad: slide left or right, slide up to jump"><span class="pad-cross">↔</span><span class="thumb-knob"></span></div><span>MOVE · UP TO JUMP</span></div><div class="thumb-control bomb-control"><div class="bomb-button" data-pad="bomb" role="button" aria-label="Bomb: hold to charge, release to throw along your last aim"><span class="thumb-knob"></span></div><span>BOMB · HOLD</span></div><div class="thumb-control aim-control"><div class="thumb-pad" data-pad="aim" aria-label="Hook pad: drag from center to aim and fire, release to let go"><span class="pad-cross">✧</span><span class="thumb-knob"></span></div><span>AIM · HOLD TO HOOK</span></div></section></div>
<p id="touch-help" class="intro" hidden>Left thumb: slide sideways to move, up to jump; hold up for height. Right thumb: start near the center and drag toward your target to fire, keep holding to pull, release to let go. Release and drag again for another shot.</p>
<section class="controls"><button id="start" disabled>Enter the belfry</button><button id="reset" disabled>Restart experiment</button><label><input id="debug" type="checkbox"> Show collision shapes</label><label><input id="atmosphere" type="checkbox" checked> Atmosphere</label><a id="study">Art showcase</a><button id="retry" hidden>Retry graphics</button></section>
<p id="status" role="status" data-state="loading">Loading the belfry…</p>
<p class="intro desktop-help">A / D or ← / → to move · Space to jump (hold for height) · Mouse to aim · Hold left mouse to hook and pull · Release to let go · R to reset. Click the scene to focus.</p>
<details><summary>Movement workshop</summary><form id="tuning" class="controls"></form><p>Apply restarts the exercise. Settings travel with the room checkpoint. Solid platforms: aim around their edges to climb higher.</p></details>`;
  document.body.classList.add("playground");
  document.querySelector("h1")!.textContent = "Hook Havok";
  const roster = document.createElement("div");
  roster.id = "roster";
  roster.setAttribute("aria-live", "polite");
  roster.setAttribute("role", "list");
  el("roster").replaceWith(roster);
  const paintRoster = createRoster(roster);
  document
    .querySelector('[data-pad="move"]')!
    .setAttribute(
      "aria-label",
      "Move pad: sideways to move, up to jump, down to drop through",
    );
  document.querySelector(".move-control > span")!.textContent =
    "MOVE · UP JUMP · DOWN DROP";
  el("touch-help").textContent =
    "Left thumb: sideways to move, up to jump, down to drop through a ledge. Release down before dropping again. Right thumb: drag from center to aim and fire, hold to pull, release to let go. Bomb button: hold to charge, release to throw along your last aim (forward and up before you have aimed).";
  document.querySelector(".desktop-help")!.textContent = KEYS_HELP;
  document.querySelector("details > p")!.textContent =
    "Apply restarts the exercise. Platforms catch players from above; hooks still attach to every surface. Dropping releases your hook.";

  const {
    rulesPanel,
    mapHelp,
    trials,
    jumpMode,
    wireMode,
    bombMode,
    keyboardMode,
  } = mountRules();
  const { zoneBoxes, followCam } = addZones(trials);
  const {
    powerMode,
    powerMask,
    powerInputs,
    showPowers,
    enablePowers,
    resetPowers,
  } = addPowers(trials);
  const { botCount, botLevel, botConfirm } = addBots(rulesPanel);
  const host = el<HTMLDivElement>("scene"),
    status = el<HTMLParagraphElement>("status"),
    start = el<HTMLButtonElement>("start"),
    reset = el<HTMLButtonElement>("reset"),
    retry = el<HTMLButtonElement>("retry");

  return {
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
  };
}
export type PlaygroundLayout = ReturnType<typeof mountPlayground>;
