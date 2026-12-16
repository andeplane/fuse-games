import {
  partyGame,
  validPartyConfig,
  type PartyConfig,
} from "fuse-network-protocol";
import type { SafeStorage } from "fuse-ui/safe-storage";
import type { LobbyTools } from "./lobby-tools.js";

interface SavedCup {
  name: string;
  config: PartyConfig;
}

const storageKey = "fuse.party.cups.v1";
const maxSaved = 12;

function savedCups(storage: SafeStorage): SavedCup[] {
  const raw = storage.getItem(storageKey);
  if (!raw || raw.length > 32_768) return [];
  try {
    const cups: unknown = JSON.parse(raw);
    if (!Array.isArray(cups)) return [];
    return cups
      .slice(0, maxSaved)
      .filter(
        (cup): cup is SavedCup =>
          !!cup &&
          Object.keys(cup).length === 2 &&
          typeof cup.name === "string" &&
          !!cup.name.trim() &&
          cup.name.length <= 32 &&
          [2, 3, 4, 5].some((count) => validPartyConfig(cup.config, count)),
      );
  } catch {
    return [];
  }
}

export function createSavedCups(tools: LobbyTools, storage: SafeStorage) {
  const { el, host, count, control, change, open, field } = tools;
  const saveHistory: SavedCup[][] = [];
  function undoSave() {
    const previous = saveHistory.pop();
    if (!previous) return;
    storage.setItem(storageKey, JSON.stringify(previous));
    showSaves();
  }

  function showSaves() {
    const cups = savedCups(storage);
    const name = el("input");
    name.maxLength = 32;
    name.placeholder = "Friday Cup";
    const list = el("div", "", "party-saves");
    const note = el(
      "p",
      "Saved on this device. Saving the same name replaces that Cup. Loading a Cup clears home picks.",
    );
    note.setAttribute("role", "status");
    function write(next: SavedCup[]) {
      const data = JSON.stringify(next);
      storage.setItem(storageKey, data);
      if (storage.getItem(storageKey) !== data) {
        note.textContent = "Couldn’t save on this device.";
        return;
      }
      saveHistory.push(cups);
      if (saveHistory.length > maxSaved) saveHistory.shift();
      showSaves();
    }
    const save = control(
      "Save",
      () => {
        const title = name.value.trim();
        if (!title || !host() || !validPartyConfig(tools.state.config, count()))
          return;
        // Keep the played rules, including home overrides, without the owners.
        const picks = tools.state.config.picks.map(
          (pick) =>
            tools.state.players.find(
              (player) => player.home?.gameId === pick.gameId,
            )?.home ?? pick,
        );
        const next = [
          { name: title, config: { ...tools.state.config, picks } },
          ...cups.filter((c) => c.name !== title),
        ];
        if (next.length > maxSaved) {
          note.textContent = "Delete a saved Cup to make room.";
          return;
        }
        write(next);
      },
      "fui-button-primary",
    );
    save.disabled = true;
    name.oninput = () => {
      save.disabled =
        !name.value.trim() || !validPartyConfig(tools.state.config, count());
    };
    for (const cup of cups) {
      const row = el("div");
      const load = control(cup.name, () => change(cup.config, true));
      load.disabled = !validPartyConfig(cup.config, count());
      load.append(
        el(
          "small",
          load.disabled
            ? "Unavailable for this group"
            : cup.config.picks
                .map((p) => partyGame(p.gameId)!.name)
                .join(" · "),
        ),
      );
      const discard = control("Delete", () =>
        write(cups.filter((c) => c !== cup)),
      );
      discard.setAttribute("aria-label", `Delete ${cup.name}`);
      row.append(load, discard);
      list.append(row);
    }
    const restore = control("Undo saved changes", undoSave);
    restore.disabled = !saveHistory.length;
    open(
      "Saved Cups",
      [field("Save this Cup as", name), note, list, restore],
      save,
    );
  }

  return { showSaves, undoSave };
}
