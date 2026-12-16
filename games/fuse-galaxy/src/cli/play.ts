/**
 * One seat played from a terminal against bots. The match waits for the player: commands are typed, held for the
 * next tick, and `next` plays ticks. The player is shown their view and nothing else, as any client would be.
 */
import {
  commandProblemFor,
  createEnv,
  legalCommands,
  type Command,
  type MatchSetup,
  type Policy,
  type Rules,
  type World,
} from "../engine/index.js";
import { HELP, parseInput } from "./input.js";
import {
  eventLine,
  renderLegal,
  renderStandings,
  renderView,
} from "./render.js";

export interface Terminal {
  /** The next line the player types, or undefined when there is no more input. */
  readLine(prompt: string): Promise<string | undefined>;
  write(text: string): void;
}

export interface PlayOptions {
  readonly seed: number;
  readonly setup: MatchSetup;
  readonly rules: Rules;
  /** The seat the player takes. */
  readonly seat: number;
  /** What plays every other planet. */
  readonly policy: Policy;
  readonly terminal: Terminal;
}

function begin(options: PlayOptions) {
  const { seed, setup, rules, seat, policy, terminal } = options;
  const env = createEnv({ rules, neutralPolicy: policy });
  const queued: Command[] = [];
  return {
    terminal,
    env,
    rules,
    seat,
    policy,
    step: env.reset(seed, setup),
    queued,
  };
}
type Session = ReturnType<typeof begin>;
function queue(session: Session, command: Command) {
  const { step, seat, terminal, rules, queued } = session;
  const problem = commandProblemFor(step.views[seat]!, command, rules);
  if (problem) terminal.write(`Cannot do that: ${problem}`);
  else {
    queued.push(command);
    terminal.write(`Queued for the next tick: ${command.type}`);
  }
}
function advance(session: Session, ticks: number) {
  const { terminal, seat, rules, policy, env } = session;
  const mine = () => session.step.views[seat]!;
  // What the player was told on the ticks that pass without a view being shown.
  const missed: string[] = [];
  for (let played = 0; played < ticks && !session.step.done; played++) {
    for (const event of played > 0 ? mine().events : [])
      missed.push(`Tick ${session.step.tick}: ${eventLine(event)}`);
    const commands = new Map<number, readonly Command[]>();
    for (const view of session.step.views)
      commands.set(
        view.self,
        view.self === seat ? session.queued : policy(view, rules),
      );
    session.queued = [];
    session.step = env.step(commands);
  }
  if (missed.length > 0) terminal.write(missed.join("\n"));
  terminal.write(renderView(mine(), rules));
}

/**
 * Plays until the match ends or the player leaves; returns the world it stopped in, which is the caller's to keep
 * from the player while the match is unfinished.
 */
export async function playSession(options: PlayOptions): Promise<World> {
  const session = begin(options);
  const { env, terminal, rules, seat } = session;
  const mine = () => session.step.views[seat]!;
  terminal.write(HELP);
  terminal.write(renderView(mine(), rules));
  while (!session.step.done) {
    const line = await terminal.readLine(`tick ${session.step.tick}> `);
    if (line === undefined) break;
    const input = parseInput(line);
    if (input.kind === "quit") break;
    switch (input.kind) {
      case "nothing":
        break;
      case "help":
        terminal.write(HELP);
        break;
      case "view":
        terminal.write(renderView(mine(), rules));
        break;
      case "legal":
        terminal.write(renderLegal(legalCommands(mine(), rules)));
        break;
      case "error":
        terminal.write(`Not understood: ${input.message}`);
        break;
      case "command":
        queue(session, input.command);
        break;
      case "next":
        advance(session, input.ticks);
        break;
    }
  }
  // The whole world is shown only once the match is over. A player who leaves early has seen their view and gets
  // nothing more, or leaving would be a way to look through the fog.
  terminal.write(
    session.step.done
      ? renderStandings(env.world(), rules)
      : `Stopped at tick ${session.step.tick}, no result`,
  );
  return env.world();
}
