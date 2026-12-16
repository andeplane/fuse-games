import {
  activeBinding,
  readGamepads,
  STANDARD_PAD,
  type PadAssignment,
} from "../client/controller-gamepad.js";
import { MAX_PLAYERS, SOLO_RIDERS } from "../engine/tuning.js";
import {
  LOCAL_KEYBOARD_PRESETS,
  type KeyboardControls,
} from "../client/controller-keyboard.js";
import { seatRiderName } from "../engine/rider-name.js";
import { setIfChanged } from "./dom.js";
import {
  setupForm,
  addKeyboardPlayer,
  addController,
  type PadRow,
  type SetupForm,
} from "./local-setup-form.js";
export type LocalPlayer = { name: string } & (
  { pad: PadAssignment; keys?: never } | { keys: KeyboardControls; pad?: never }
);
export interface LocalSetupEnvironment {
  document: Document;
  readPads: () => ReturnType<typeof readGamepads>;
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
  onPageHide: (callback: () => void) => void;
  onPageRestore: (callback: () => void) => void;
  backUrl: string;
}

function setupState({ selected, keyboards }: SetupForm) {
  const players = selected(),
    count = players.length + keyboards.size;
  const keyCodes = [...keyboards.values()].flatMap((row) =>
    Object.values(row.controls).map((select) => select.value),
  );
  const conflictingKeys = new Set(keyCodes).size !== keyCodes.length;
  const ready =
    count > 0 &&
    count <= MAX_PLAYERS &&
    !conflictingKeys &&
    [...keyboards.values()].every((r) => seatRiderName(r.name.value)) &&
    players.every((r) => r.mapping && seatRiderName(r.name.value));
  return { count, conflictingKeys, ready };
}

function finishCalibration(
  row: PadRow,
  calibration: NonNullable<PadRow["calibration"]>,
) {
  row.calibration = undefined;
  const [left, right, bomb] = calibration.bindings;
  if (new Set(calibration.bindings.map((b) => JSON.stringify(b))).size === 3) {
    row.mapping = {
      left: [left!],
      right: [right!],
      bomb: [bomb!],
    };
    return "Connected · configured";
  }
  row.error = "Controls must differ. Configure again.";
  return row.error;
}

function controllerStatus(row: PadRow) {
  if (!row.pad.connected) return "Disconnected · reconnect this controller";
  const { calibration } = row;
  if (!calibration)
    return row.mapping
      ? "Connected · ready"
      : (row.error ?? "Connected · configure controls to play");
  const binding = activeBinding(row.pad, calibration.step === 2);
  if (!activeBinding(row.pad)) calibration.neutral = true;
  if (calibration.neutral && binding) {
    calibration.bindings.push(binding);
    calibration.step++;
    calibration.neutral = false;
    if (calibration.step === 3) return finishCalibration(row, calibration);
  }
  return calibration.neutral
    ? [
        "Move your stick / D-pad LEFT",
        "Move your stick / D-pad RIGHT",
        "Press your FIRE button",
      ][calibration.step]!
    : "Release all buttons and center the sticks";
}

function readControllers(form: SetupForm, env: LocalSetupEnvironment) {
  const { rows, retry } = form;
  const result = env.readPads();
  const failed = Boolean(result.error);
  const failure = result.error ?? "";
  setIfChanged(retry, "hidden", !failed);
  for (const row of rows.values()) row.pad = { ...row.pad, connected: false };
  for (const pad of result.pads) {
    const row = rows.get(pad.index);
    if (!row) {
      addController(form, pad);
      continue;
    }
    if (row.pad.id !== pad.id) {
      row.mapping = pad.mapping === "standard" ? STANDARD_PAD : undefined;
      row.calibration = undefined;
      row.error = undefined;
      setIfChanged(row.detail, "textContent", pad.id);
    }
    row.pad = pad;
  }
  for (const row of rows.values())
    setIfChanged(row.status, "textContent", controllerStatus(row));
  return { failed, failure };
}

function refresh(form: SetupForm, failure: string) {
  const { start, addKeyboard, status, keyboards } = form;
  const { count, conflictingKeys, ready } = setupState(form);
  setIfChanged(start, "disabled", !ready);
  setIfChanged(
    addKeyboard,
    "disabled",
    count >= MAX_PLAYERS || keyboards.size >= LOCAL_KEYBOARD_PRESETS.length,
  );
  setIfChanged(
    status,
    "textContent",
    (conflictingKeys
      ? "Each keyboard player needs separate keys. Choose a different key for repeated bindings."
      : "") ||
      failure ||
      (count > MAX_PLAYERS
        ? "Choose at most eight players."
        : count
          ? `${count} player${count === 1 ? "" : "s"} · ${Math.max(0, SOLO_RIDERS - count)} AI rivals`
          : "No controllers detected yet. Press a button, or add a keyboard player."),
  );
}

function selectedPlayers({ keyboards, selected }: SetupForm) {
  const players: LocalPlayer[] = [...keyboards.values()].map((row) => ({
    name: seatRiderName(row.name.value)!,
    keys: {
      left: row.controls.left.value,
      right: row.controls.right.value,
      bomb: row.controls.bomb.value,
    },
  }));
  for (const row of selected())
    players.push({
      name: seatRiderName(row.name.value)!,
      pad: {
        index: row.pad.index,
        id: row.pad.id,
        mapping: row.mapping!,
        standard: row.pad.mapping === "standard",
      },
    });
  return players;
}

/** Setup is page-local: no controller identity or binding is persisted. */
export function setupLocalPlayers(
  app: HTMLElement,
  environment?: LocalSetupEnvironment,
): Promise<LocalPlayer[]> {
  const env = environment ?? {
    document: app.ownerDocument,
    readPads: () => readGamepads(navigator),
    requestFrame: (callback: () => void) => requestAnimationFrame(callback),
    cancelFrame: (id: number) => cancelAnimationFrame(id),
    onPageHide: (callback: () => void) =>
      window.addEventListener("pagehide", callback),
    onPageRestore: (callback: () => void) =>
      window.addEventListener("pageshow", (event) => {
        if (event.persisted) callback();
      }),
    backUrl: "./",
  };
  return new Promise((resolve) => {
    const form = setupForm(app, env);
    const { addKeyboard, start, retry } = form;
    let failed = false,
      done = false,
      finished = false,
      frame = 0,
      failure = "";
    retry.onclick = () => {
      failed = false;
    };
    addKeyboard.onclick = () => addKeyboardPlayer(form);
    const poll = () => {
      if (done) return;
      if (!failed) ({ failed, failure } = readControllers(form, env));
      refresh(form, failure);
      frame = env.requestFrame(poll);
    };
    start.onclick = () => {
      // A form edit and click can arrive before the next animation frame updates the button.
      if (done || !setupState(form).ready) return;
      const players = selectedPlayers(form);
      done = true;
      finished = true;
      env.cancelFrame(frame);
      resolve(players);
    };
    env.onPageHide(() => {
      done = true;
      env.cancelFrame(frame);
    });
    env.onPageRestore(() => {
      if (finished || !done) return;
      done = false;
      poll();
    });
    poll();
  });
}
