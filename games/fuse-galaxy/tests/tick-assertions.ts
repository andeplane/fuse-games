import {
  DEFAULT_RULES as RULES,
  applyTick,
  type Command,
  type DeepReadonly,
  type GameEvent,
  type Rules,
  type UntrustedSubmission,
  type World,
} from "../src/engine/index.js";

/** Commands from one player, in order. */
export const from = (
  player: number,
  ...commands: Command[]
): UntrustedSubmission[] => commands.map((command) => ({ player, command }));

/** One tick with these submissions, which the engine takes as untrusted data. */
export const tick = (
  world: World,
  submissions: readonly unknown[] = [],
  rules: Rules = RULES,
): World => applyTick(world, submissions, rules);

/** This many ticks with nothing submitted. */
export function idle(world: World, ticks: number, rules: Rules = RULES): World {
  let now = world;
  for (let count = 0; count < ticks; count++) now = applyTick(now, [], rules);
  return now;
}

type Rejection = Extract<DeepReadonly<GameEvent>, { type: "rejected" }>;

export const rejections = (world: World): Rejection[] =>
  world.events.filter((event): event is Rejection => event.type === "rejected");

/** Why the last tick refused what it refused. */
export const reasons = (world: World): string[] =>
  rejections(world).map((event) => event.reason);

/** The reason one command from one player is refused in this world, or undefined when it is carried out. */
export const refusal = (
  world: World,
  player: number,
  command: Command,
  rules: Rules = RULES,
): string | undefined => reasons(tick(world, from(player, command), rules))[0];

export const eventsOf = <T extends GameEvent["type"]>(
  world: World,
  type: T,
): Extract<DeepReadonly<GameEvent>, { type: T }>[] =>
  world.events.filter(
    (event): event is Extract<DeepReadonly<GameEvent>, { type: T }> =>
      event.type === type,
  );
