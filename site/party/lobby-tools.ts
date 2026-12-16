import type {
  PartyGame,
  PartyPick,
  PartyConfig,
  PartySnapshot,
} from "fuse-network-protocol";
import type { elementsFor, createDialog } from "fuse-ui";

export function partyColor(slot: number): string {
  return (
    ["#16e7ff", "#ff72b3", "#b6ff4d", "#ffe46b", "#be9bff"][slot] ?? "#eefaff"
  );
}

export const plural = (unit: string, n: number) =>
  n === 1 ? unit : unit === "match" ? "matches" : unit + "s";

export function partyDuration(
  pick: Pick<PartyPick, "rounds" | "minutes">,
  game: PartyGame,
) {
  return pick.minutes
    ? `${pick.minutes} min`
    : `${pick.rounds} ${plural(game.unit, pick.rounds)}`;
}

export interface LobbyTools {
  readonly state: PartySnapshot;
  doc: Document;
  el: ReturnType<typeof elementsFor>;
  dialog: ReturnType<typeof createDialog>;
  host(): boolean;
  count(): number;
  change(config: PartyConfig, clearHomes?: boolean): boolean;
  control(label: string, run: () => void, cls?: string): HTMLButtonElement;
  open(
    title: string,
    content: HTMLElement[],
    action?: HTMLButtonElement,
    gameId?: string,
  ): void;
  field(text: string, input: HTMLElement): HTMLLabelElement;
  selector(
    options: readonly { id: string; label: string }[],
    current: string,
  ): HTMLSelectElement;
}
