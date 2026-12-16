import { el } from "fuse-ui";
import {
  DEFAULT_SETTINGS,
  ROUND_SECONDS,
  WIN_TARGETS,
  type Settings,
} from "../engine/index.js";
import type { GameRoom } from "./depot-room.js";
import { keyHelp, howToPlay } from "./driver-guide.js";

export function createMatchSettings(game: GameRoom) {
  // Depot rules: the host's to change.
  let settings: Settings = { ...DEFAULT_SETTINGS };
  const rules = el("div", "", "ff-rules");
  const choice = <K extends keyof Settings>(
    key: K,
    label: string,
    options: readonly [Settings[K], string][],
  ) => {
    const row = el("label", "", "ff-rule-setting"),
      select = el("select");
    select.name = key;
    for (const [value, text] of options) {
      const option = el("option", text);
      option.value = String(value);
      select.append(option);
    }
    select.onchange = () => {
      const picked = options.find(([value]) => String(value) === select.value);
      if (!picked) return;
      // Kept at once, so a second change before the next frame builds on this one rather than undoing it.
      settings = { ...settings, [key]: picked[0] };
      game.network.runtime.command({ type: "settings", settings });
    };
    row.append(el("span", label), select);
    rules.append(row);
    return (value: Settings[K], editable: boolean) => {
      if (select.value !== String(value)) select.value = String(value);
      select.disabled = !editable;
    };
  };
  const showWins = choice(
    "wins",
    "ROUND WINS TO WIN",
    WIN_TARGETS.map((wins) => [wins, String(wins)] as const),
  );
  const showSeconds = choice(
    "seconds",
    "ROUND LENGTH",
    ROUND_SECONDS.map((seconds) => [seconds, `${seconds} seconds`] as const),
  );
  const lobbyActions = el("div", "", "ff-lobby-actions");
  lobbyActions.append(game.lobby.start);
  const depotRules = el("div", "", "ff-depot-rules");
  depotRules.append(
    el("h2", "DEPOT RULES", "fui-lobby-title"),
    rules,
    game.lobby.lobbyNote,
    lobbyActions,
    keyHelp(),
  );
  depotRules.hidden = game.access.display;
  game.lobby.lobbySide.append(depotRules);
  game.lobby.element.append(game.lobby.lobbyMain, game.lobby.lobbySide);
  const lobbyRules = howToPlay();
  lobbyRules.prepend(el("h2", "HOW TO PLAY", "ff-howto-title"));
  lobbyRules.classList.add("ff-howto-lobby");
  lobbyRules.hidden = true;
  return {
    get values() {
      return settings;
    },
    set values(value: typeof settings) {
      settings = value;
    },
    lobbyRules,
    rules,
    showWins,
    showSeconds,
  };
}
