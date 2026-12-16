import { createPendingSettings, el } from "fuse-ui";
import { DEFAULT_SETTINGS } from "../engine/index.js";
import type { View, Settings } from "../online/game.js";
import { CLASSIC_LEVELS } from "../engine/classic/level.js";
import type { RoomContext } from "./room-context.js";

function createFields(ctx: RoomContext) {
  const settingsPanel = el("div", "", "liero-settings");
  const pendingSettings = createPendingSettings<typeof DEFAULT_SETTINGS>(() =>
    performance.now(),
  );
  const patchSettings = (patch: Partial<typeof DEFAULT_SETTINGS>) => {
    if (ctx.host && ctx.last?.stage === "lobby")
      if (
        ctx.runtime.command({
          type: "settings",
          settings: pendingSettings.with(ctx.last.settings, patch),
        })
      )
        pendingSettings.sent(patch);
  };
  const settingLabel = (name: string, control: HTMLElement) => {
    const label = el("label");
    label.append(el("span", name), control);
    settingsPanel.append(label);
  };
  const levelChoice = el("select");
  levelChoice.setAttribute("aria-label", "Level");
  for (const level of CLASSIC_LEVELS) {
    const option = el(
      "option",
      `${level.name} · ${level.width} × ${level.height}`,
    );
    option.value = level.id;
    levelChoice.append(option);
  }
  levelChoice.onchange = () => {
    const level = CLASSIC_LEVELS.find((item) => item.id === levelChoice.value);
    if (level) patchSettings({ level: level.id });
  };
  settingLabel("Level", levelChoice);
  const restrictions = el("select");
  for (const [value, name] of [
    ["standard-100lt", "Standard 100lt"],
    ["all", "All 38 Classic weapons"],
  ]) {
    const option = el("option", name);
    option.value = value!;
    restrictions.append(option);
  }
  restrictions.onchange = () =>
    patchSettings({
      restrictionPreset:
        restrictions.value === "all" ? "all" : "standard-100lt",
    });
  settingLabel("Weapons", restrictions);
  const killLimit = el("input");
  killLimit.type = "number";
  killLimit.min = "-1";
  killLimit.max = "150";
  killLimit.step = "1";
  killLimit.onchange = () => {
    if (killLimit.validity.valid)
      patchSettings({ killLimit: Number(killLimit.value) });
  };
  settingLabel("Kill limit (−1: unlimited)", killLimit);
  const timeLimit = el("input");
  timeLimit.type = "number";
  timeLimit.min = "-1";
  timeLimit.max = "20";
  timeLimit.step = "0.5";
  timeLimit.onchange = () => {
    if (timeLimit.validity.valid)
      patchSettings({
        timeLimitMs:
          Number(timeLimit.value) < 0
            ? -1
            : Math.round(Number(timeLimit.value) * 60_000),
      });
  };
  settingLabel("Minutes (−1: unlimited)", timeLimit);
  const loading = el("input");
  loading.type = "number";
  loading.min = "0";
  loading.max = "500";
  loading.step = "1";
  loading.onchange = () => {
    if (loading.validity.valid)
      patchSettings({ loadingTime: Number(loading.value) });
  };
  settingLabel("Loading time %", loading);
  const bonuses = el("input");
  bonuses.type = "checkbox";
  bonuses.onchange = () => patchSettings({ bonuses: bonuses.checked });
  settingLabel("Health and weapon bonuses", bonuses);
  const selfInjure = el("input");
  selfInjure.type = "checkbox";
  selfInjure.onchange = () => patchSettings({ selfInjure: selfInjure.checked });
  settingLabel("Weapons can injure their owner", selfInjure);

  return {
    settingsPanel,
    pendingSettings,
    levelChoice,
    restrictions,
    killLimit,
    timeLimit,
    loading,
    bonuses,
    selfInjure,
  };
}
function updateValues(
  fields: ReturnType<typeof createFields>,
  ctx: RoomContext,
  frame: View,
  settings: Settings,
  preset: string,
) {
  const {
    levelChoice,
    restrictions,
    killLimit,
    timeLimit,
    loading,
    bonuses,
    selfInjure,
  } = fields;
  const { host, display } = ctx;
  const inLobby = frame.stage === "lobby";
  for (const control of [
    levelChoice,
    restrictions,
    killLimit,
    timeLimit,
    loading,
    bonuses,
    selfInjure,
  ])
    control.disabled = !host || !inLobby || display;
  if (document.activeElement !== levelChoice)
    levelChoice.value = settings.level;
  if (document.activeElement !== restrictions) restrictions.value = preset;
  if (document.activeElement !== killLimit)
    killLimit.value = String(frame.settings.killLimit);
  if (document.activeElement !== timeLimit)
    timeLimit.value = String(
      frame.settings.timeLimitMs < 0 ? -1 : frame.settings.timeLimitMs / 60_000,
    );
  if (document.activeElement !== loading)
    loading.value = String(frame.settings.loadingTime);
  if (document.activeElement !== bonuses)
    bonuses.checked = frame.settings.bonuses;
  if (document.activeElement !== selfInjure)
    selfInjure.checked = frame.settings.selfInjure;
}

export function createMatchSettings(ctx: RoomContext) {
  const fields = createFields(ctx);
  return {
    settingsPanel: fields.settingsPanel,
    pendingSettings: fields.pendingSettings,
    update: (frame: View, settings: Settings, preset: string) =>
      updateValues(fields, ctx, frame, settings, preset),
  };
}
