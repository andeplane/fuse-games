import { button, el } from "./dom.js";
import type { RoomShell } from "./room-shell.js";
import type { RoomAdmission } from "./room-admission.js";
function createSlot(shell: RoomShell, admission: RoomAdmission, index: number) {
  const { doc, options } = shell;
  const { moving, joinSlot } = admission;
  const slot = el("div", "", "fui-room-open-slot", doc);
  // The number is the seat's own: a label says more only when a game has more to say.
  const chip = el("span", String(index + 1), "fui-slot-chip", doc);
  chip.setAttribute("aria-hidden", "true");
  if (!options.slotLabel) slot.classList.add("fui-slot-plain");
  const label = el("span", "", "fui-slot-label", doc);
  const controls = el("div", "", "fui-slot-controls", doc);
  const occupant = el("ul", "", "fui-slot-occupant", doc);
  const join = button("Join", "fui-slot-join", doc),
    ai = button("Add AI", "fui-slot-ai", doc);
  join.onclick = () => {
    if (moving()) options.onMove!(index);
    else joinSlot(index);
  };
  ai.onclick = () => {
    if (options.addAI) {
      options.addAI.dataset.slot = String(index);
      options.addAI.click();
    }
  };
  controls.append(join, ai);
  slot.append(chip, label, controls, occupant);
  if (options.slotColor)
    slot.style.setProperty("--slot-color", options.slotColor(index));
  slot.dataset.slot = String(index);
  return slot;
}
function collectRows({ options, slots, roster }: RoomShell) {
  // Keep references before clearing old slots: a team switch moves a persistent roster row.
  const rows = new Map<number, HTMLElement>();
  const registered =
    "entries" in options.roster
      ? [...options.roster.entries()].map(([, row]) => row)
      : [];
  for (const row of [
    ...slots.querySelectorAll<HTMLElement>(".fui-slot-occupant > [data-slot]"),
    ...roster.querySelectorAll<HTMLElement>("[data-slot]"),
    ...registered,
  ]) {
    if (row.dataset.slot !== undefined) rows.set(Number(row.dataset.slot), row);
  }
  return rows;
}
function labelSlot(
  { options }: RoomShell,
  slot: HTMLElement,
  index: number,
  taken: boolean,
) {
  const custom = options.slotLabel?.(index);
  const label = taken
    ? (custom ?? `Seat ${index + 1}`)
    : custom
      ? `${custom} · Open`
      : "Open seat";
  const text = slot.querySelector(".fui-slot-label")!;
  if (text.textContent !== label) text.textContent = label;
  slot.classList.toggle("fui-slot-occupied", taken);
  slot.classList.toggle(
    "fui-slot-plain",
    !options.slotLabel || (taken && !!options.slotLabelOpenOnly),
  );
  (slot.querySelector(".fui-slot-controls") as HTMLElement).hidden = taken;
  if (!taken) slot.querySelector(".fui-slot-occupant")!.replaceChildren();
}
function updateControls(
  { options, compact }: RoomShell,
  entry: RoomAdmission,
  slot: HTMLElement,
  taken: boolean,
) {
  const { moving } = entry;
  const join = slot.querySelector<HTMLButtonElement>(".fui-slot-join")!,
    ai = slot.querySelector<HTMLButtonElement>(".fui-slot-ai")!;
  const move = moving(),
    joinText = move ? (compact ? "Move here" : "Sit here") : "Join";
  if (join.textContent !== joinText) join.textContent = joinText;
  join.hidden = !move && (!entry.form || entry.form.hidden);
  join.disabled =
    !move &&
    (entry.form?.querySelector<HTMLButtonElement>('button[type="submit"]')
      ?.disabled ??
      false);
  ai.hidden = !options.addAI || options.addAI.hidden;
  ai.disabled = options.addAI?.disabled ?? true;
  // Open, with nothing this viewer can do about it: the seat says so quietly and takes less room.
  slot.classList.toggle("fui-slot-idle", !taken && join.hidden && ai.hidden);
}
function restoreRows(
  rows: Map<number, HTMLElement>,
  emptySlots: HTMLElement[],
  occupied: number,
  occupiedSlots: Set<number> | undefined,
) {
  for (const [index, row] of rows) {
    if (occupiedSlots ? !occupiedSlots.has(index) : index >= occupied) continue;
    const target = emptySlots[index]?.querySelector(".fui-slot-occupant");
    if (
      target &&
      (target.firstElementChild !== row || target.children.length !== 1)
    )
      target.replaceChildren(row);
  }
}
export function createSeats(
  shell: RoomShell,
  entry: RoomAdmission,
  state: {
    readonly capacity: number;
    readonly occupiedSlots: Set<number> | undefined;
  },
) {
  const { slots, options, count } = shell;
  const emptySlots: HTMLElement[] = [];
  for (let i = 0; i < options.capacity; i++) {
    const slot = createSlot(shell, entry, i);
    emptySlots.push(slot);
    slots.append(slot);
  }
  return function updateSeats(occupied: number) {
    const renderedCapacity = Math.max(
      state.capacity,
      occupied,
      ...[...(state.occupiedSlots ?? [])].map((slot) => slot + 1),
    );
    while (emptySlots.length < renderedCapacity) {
      const slot = createSlot(shell, entry, emptySlots.length);
      emptySlots.push(slot);
      slots.append(slot);
    }
    const rows = collectRows(shell);
    const text = `${occupied} / ${state.capacity}`;
    if (count.textContent !== text) count.textContent = text;
    emptySlots.forEach((slot, index) => {
      const taken = state.occupiedSlots
        ? state.occupiedSlots.has(index)
        : index < occupied;
      slot.hidden = index >= state.capacity && !taken;
      labelSlot(shell, slot, index, taken);
      updateControls(shell, entry, slot, taken);
    });
    restoreRows(rows, emptySlots, occupied, state.occupiedSlots);
  };
}
