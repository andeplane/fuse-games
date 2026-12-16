import { type TruckInput } from "../game/sim/input.js";

/** The keys a driver holds, read every frame rather than on each event, so a held turn keeps turning. */
export function keyboardControls(
  blocked: () => boolean,
  itemChanged: () => void,
): {
  read: () => TruckInput;
  clear: () => void;
  stop: () => void;
} {
  const down = new Set<string>();
  const key = (event: KeyboardEvent) => event.key.toLowerCase();
  const onDown = (event: KeyboardEvent) => {
    if (blocked()) return;
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLButtonElement
    )
      return;
    down.add(key(event));
    if (key(event) === "e" && !event.repeat) itemChanged();
    if ([" ", "arrowleft", "arrowright", "arrowup"].includes(key(event)))
      event.preventDefault();
  };
  const onUp = (event: KeyboardEvent) => {
    if (down.delete(key(event)) && key(event) === "e") itemChanged();
  };
  const clear = () => down.clear();
  addEventListener("keydown", onDown);
  addEventListener("keyup", onUp);
  addEventListener("blur", clear);
  return {
    clear,
    read: () => ({
      left: down.has("arrowleft") || down.has("a"),
      right: down.has("arrowright") || down.has("d"),
      gas: down.has("arrowup") || down.has("w"),
      nitro: down.has("shift") || down.has(" "),
      brake: false,
      item: down.has("e"),
      itemAlt: false,
    }),
    stop: () => {
      removeEventListener("keydown", onDown);
      removeEventListener("keyup", onUp);
      removeEventListener("blur", clear);
    },
  };
}
