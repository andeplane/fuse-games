import type { TickContext } from "./context.js";

export interface Phase {
  readonly name: string;
  /** `always` phases run whatever the game phase; the tick ends at the first `playing` phase when no round is in play. */
  readonly when: "always" | "playing";
  readonly run: (ctx: TickContext) => void;
}

/** Bind each diagnostic name to the same handler in every tick, independently of minification. */
export function phases<Name extends string>(
  when: Phase["when"],
  handlers: Record<Name, Phase["run"]>,
) {
  return (name: Name): Phase => ({ name, when, run: handlers[name] });
}
