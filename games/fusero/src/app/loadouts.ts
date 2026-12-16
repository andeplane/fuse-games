import { button, createDialog, el } from "fuse-ui";
import { CLASSIC_WEAPONS } from "../engine/classic/catalog.js";
import { allowedWeaponIds, defaultLoadout } from "../engine/classic/match.js";
import type { View } from "../online/game.js";
import type { RoomContext } from "./room-context.js";

function createFields(ctx: RoomContext, focusArena: () => void) {
  const loadoutPanel = el("section", "", "liero-loadout");
  loadoutPanel.append(
    el("h3", "YOUR FIVE WEAPONS"),
    el("p", "Choose a slot's weapon. Switching away pauses its reload."),
  );
  const loadoutFields = el("div", "", "liero-loadout-fields");
  const loadoutHome = el("div", "", "liero-loadout-home");
  loadoutHome.append(loadoutPanel);
  const liveLoadout = createDialog({ title: "CHOOSE WEAPONS", document });
  const liveDone = button("DONE", "fui-button-primary");
  const liveNote = el(
    "p",
    "The cave keeps running while you choose. Confirm all five slots to resume.",
    "liero-loadout-note",
  );
  liveLoadout.actions.append(liveDone);
  const openLiveLoadout = () => {
    const worm = ctx.last?.world?.worms.find((worm) => worm.id === ctx.me);
    if (!worm || ctx.last?.stage !== "running") return;
    liveNote.textContent =
      "The cave keeps running while you choose. Confirm all five slots to resume.";
    loadoutPanel.hidden = false;
    loadoutSelects.forEach((field, index) => {
      field.disabled = false;
      field.value = String(worm.slots[index]!.weaponId);
    });
    liveLoadout.show({
      title: "CHOOSE WEAPONS",
      content: [liveNote, loadoutPanel],
    });
    loadoutSelects[0]?.focus();
  };
  liveDone.onclick = () => {
    if (ctx.runtime.loadout(loadoutSelects.map((field) => Number(field.value))))
      liveLoadout.dialog.close();
    else
      liveNote.textContent =
        "Could not confirm weapons. Check your connection and try DONE again.";
  };
  liveLoadout.dialog.addEventListener("close", () => {
    loadoutHome.append(loadoutPanel);
    if (ctx.last?.stage === "running") focusArena();
  });
  const loadoutSelects = Array.from({ length: 5 }, (_, index) => {
    const label = el("label"),
      select = el("select");
    label.append(el("span", `Slot ${index + 1}`), select);
    select.setAttribute("aria-label", `Weapon slot ${index + 1}`);
    select.onchange = () => {
      if (ctx.last?.stage === "lobby")
        ctx.runtime.loadout(loadoutSelects.map((field) => Number(field.value)));
    };
    loadoutFields.append(label);
    return select;
  });
  loadoutPanel.append(loadoutFields);

  return {
    loadoutSelects,
    loadoutPanel,
    liveLoadout,
    loadoutHome,
    openLiveLoadout,
    shownPreset: "",
    shownLoadout: "",
  };
}
type Fields = ReturnType<typeof createFields>;
function updateOptions(
  fields: Fields,
  frame: View,
  me: string,
  loadoutSettings: View["settings"],
) {
  const { liveLoadout, loadoutSelects } = fields;
  const preset = loadoutSettings.restrictionPreset;
  const selected = frame.loadouts[me] ?? defaultLoadout(loadoutSettings);
  const loadoutKey = `${preset}:${selected.join(",")}`;
  if (preset !== fields.shownPreset) {
    fields.shownPreset = preset;
    const allowed = allowedWeaponIds(loadoutSettings);
    for (const field of loadoutSelects)
      field.replaceChildren(
        ...allowed.map((id) => {
          const option = el("option", CLASSIC_WEAPONS[id]!.name);
          option.value = String(id);
          return option;
        }),
      );
    fields.shownLoadout = "";
  }
  if (loadoutKey !== fields.shownLoadout && !liveLoadout.dialog.open) {
    fields.shownLoadout = loadoutKey;
    loadoutSelects.forEach((field, index) => {
      field.value = String(selected[index]);
    });
  }
  return preset;
}
function isChoosing(frame: View, { me, display }: RoomContext) {
  const liveWorm = frame.world?.worms.find((worm) => worm.id === me);
  return (
    frame.stage === "running" && liveWorm?.weaponsReady === false && !display
  );
}

function update(
  fields: Fields,
  ctx: RoomContext,
  frame: View,
  own: boolean,
  changeWeapons: HTMLButtonElement,
) {
  const { liveLoadout, loadoutPanel, loadoutSelects } = fields;
  const { me, display } = ctx;
  const inLobby = frame.stage === "lobby";
  const selecting = isChoosing(frame, ctx);
  const loadoutSettings = inLobby ? frame.settings : frame.play;
  if (liveLoadout.dialog.open && (!own || frame.stage !== "running"))
    liveLoadout.dialog.close();
  changeWeapons.hidden = display || !own || frame.stage !== "running";
  loadoutPanel.hidden =
    (!inLobby && !liveLoadout.dialog.open) || display || !own;
  const preset = updateOptions(fields, frame, me, loadoutSettings);
  for (const field of loadoutSelects)
    field.disabled = (!inLobby && !liveLoadout.dialog.open) || !own || display;

  return { selecting, preset };
}
export function createLoadouts(ctx: RoomContext, focusArena: () => void) {
  const fields = createFields(ctx, focusArena);
  const { liveLoadout, loadoutHome, openLiveLoadout } = fields;
  return {
    liveLoadout,
    loadoutHome,
    openLiveLoadout,
    update: (frame: View, own: boolean, changeWeapons: HTMLButtonElement) =>
      update(fields, ctx, frame, own, changeWeapons),
  };
}
