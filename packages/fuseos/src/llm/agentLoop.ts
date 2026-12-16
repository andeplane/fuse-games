import type {
  AgentTool,
  AgentToolResult,
  JsonSchema,
} from "../agenttools/agentTool";
import {
  ANSWER_TOOL,
  argsSchema,
  coerceArgs,
  stepSchema,
} from "../agenttools/agentTool";

import { stepsOf, type Step } from "./agentSteps";
export { extractJsonObject, parseJsonSteps } from "./agentSteps";
import type { LlmMessage } from "./llmChat";
import type { ToolCallEvent } from "./tools";

/**
 * Clippy as an agent: the model asks for one tool at a time, the desktop runs it, the model is told what
 * happened, and so on until it answers or the step cap is reached. Two wire formats, chosen per model
 * (`modelCatalog.ts`): "json", where every reply is one `{"tool","args"}` object that web-llm's grammar holds to
 * the tools' schema, and "native", OpenAI-style `tools`/`tool_calls` for the models web-llm supports them on.
 * Pure: the model is a `complete` function, the clock a pair of timers, so a scripted fake drives every path.
 */
export type AgentLoopStyle = "json" | "native";

/** A tool as OpenAI-style function calling declares it. */
export type FunctionToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: JsonSchema };
};

export type NativeToolCall = { name: string; arguments: string };

export type AgentCompletion = {
  text: string;
  /** Present when the model answered with native tool calls. */
  toolCalls?: readonly NativeToolCall[];
};

export type AgentCompletionRequest = {
  /** The system prompt first (json), then the conversation and the steps so far. */
  messages: readonly LlmMessage[];
  signal: AbortSignal;
  /** JSON mode: the schema the reply must satisfy. */
  jsonSchema?: string;
  /** Native function calling: the tools the model may call. */
  tools?: readonly FunctionToolDef[];
};

export type AgentComplete = (
  request: AgentCompletionRequest,
) => Promise<AgentCompletion>;

export type AgentTimers = {
  setTimeout: (callback: () => void, ms: number) => number;
  clearTimeout: (handle: number) => void;
};

export const MAX_AGENT_STEPS = 8;
/** How long one reply of the model may take before the turn is given up. */
export const GENERATION_TIMEOUT_MS = 90_000;
/** How long one tool may run before the step counts as failed. */
export const TOOL_TIMEOUT_MS = 15_000;
/** How many times in a row the very same call runs before the model is told to move on. */
export const MAX_REPEATS = 2;
/** How much of a tool's result the model reads back. */
export const MAX_OBSERVATION_CHARS = 1500;

/**
 * One thing the user asked for, and the tools that would do it. The loop does not take an answer while a part
 * has had no call: a small model often does the first half of "open Paint and play music" and reports both.
 */
export type AgentChecklistItem = {
  /** The user's own words for this part, e.g. "play music". */
  part: string;
  /** Any of these tools counts as having done it. */
  tools: readonly string[];
};

/**
 * The parts no call has covered yet. Calls are matched to parts in order and each call covers one part, so
 * "open Paint and open Winamp" needs two `open_app` calls.
 */
export function missingParts(
  checklist: readonly AgentChecklistItem[],
  called: readonly string[],
): AgentChecklistItem[] {
  const unused = [...called];
  return checklist.filter((item) => {
    const index = unused.findIndex((name) => item.tools.includes(name));
    if (index === -1) return true;
    unused.splice(index, 1);
    return false;
  });
}

export type AgentLoopOptions = {
  style: AgentLoopStyle;
  complete: AgentComplete;
  tools: readonly AgentTool[];
  /** Clippy's standing instructions and the desktop as it is now. */
  system: string;
  /** The conversation so far, the new request last. */
  messages: readonly LlmMessage[];
  signal: AbortSignal;
  /** Every tool call as it starts and ends, for the step log. */
  onStep: (event: ToolCallEvent) => void;
  /** What Clippy is doing between steps ("Thinking (step 2 of 8)"). */
  onProgress: (text: string) => void;
  timers: AgentTimers;
  /** Lets the desktop catch up after a tool (a window opened must be on screen before the next step looks). */
  settle?: () => Promise<void>;
  maxSteps?: number;
  /** What the request asks for, part by part, when the desktop can tell (`requestChecklist`); empty otherwise. */
  checklist?: readonly AgentChecklistItem[];
  generationTimeoutMs?: number;
  toolTimeoutMs?: number;
};

export type AgentStopReason =
  "answered" | "step-cap" | "cancelled" | "confused" | "timeout";

export type AgentOutcome = {
  /** What Clippy says at the end. */
  text: string;
  /** How many tools ran. */
  steps: number;
  stopped: AgentStopReason;
};

export const CONFUSED_REPLY =
  "I got my wires crossed and could not work out what to do. Could you say it another way?";
export const TIMEOUT_REPLY = "That took too long, so I stopped.";
export const CANCELLED_REPLY = "Stopped.";

export function functionToolDefs(
  tools: readonly AgentTool[],
): FunctionToolDef[] {
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: argsSchema(tool),
    },
  }));
}

function clip(text: string): string {
  return text.length <= MAX_OBSERVATION_CHARS
    ? text
    : `${text.slice(0, MAX_OBSERVATION_CHARS)}... (cut)`;
}

class StepTimeout extends Error {}

/** Settles with the promise, or rejects with `StepTimeout` (after `onTimeout`) when it takes longer than `ms`. */
function withTimeout<T>(
  work: Promise<T>,
  ms: number,
  timers: AgentTimers,
  onTimeout: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const handle = timers.setTimeout(() => {
      onTimeout();
      reject(new StepTimeout());
    }, ms);
    work.then(
      (value) => {
        timers.clearTimeout(handle);
        resolve(value);
      },
      (error: unknown) => {
        timers.clearTimeout(handle);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

const RETRY_JSON =
  'That was not a tool call. Reply with exactly one JSON object and nothing else, like {"tool":"answer","args":{"text":"..."}}.';
const RETRY_NATIVE =
  "That was not a valid tool call. Call one tool, or answer the user in plain words.";
const NEXT = `If the user's request is not finished, call the next tool; if it is, call ${ANSWER_TOOL}.`;
const WRAP_UP =
  "You have used all your steps. Tell the user in one or two sentences what you did and what is left.";

/** What Clippy says when the model never got to an answer: the things that did get done. */
function summary(done: readonly string[], lead: string): string {
  return done.length === 0 ? lead : `${lead} So far: ${done.join("; ")}.`;
}

function completionReader(
  transcript: LlmMessage[],
  {
    style,
    complete,
    signal,
    tools,
    timers,
    generationTimeoutMs,
  }: Pick<
    AgentLoopOptions,
    "style" | "complete" | "signal" | "tools" | "timers"
  > & { generationTimeoutMs: number },
) {
  /** One reply of the model, cut off after the timeout; a cancel or a timeout interrupts the generation. */
  const generate = (answerOnly: boolean): Promise<AgentCompletion> => {
    const turn = new AbortController();
    const cancel = () => turn.abort();
    signal.addEventListener("abort", cancel, { once: true });
    const request: AgentCompletionRequest =
      style === "json"
        ? {
            messages: transcript,
            signal: turn.signal,
            jsonSchema: stepSchema(tools, { answerOnly }),
          }
        : {
            messages: transcript,
            signal: turn.signal,
            ...(answerOnly ? {} : { tools: functionToolDefs(tools) }),
          };
    return withTimeout(
      complete(request),
      generationTimeoutMs,
      timers,
      cancel,
    ).finally(() => signal.removeEventListener("abort", cancel));
  };

  /** The model's next steps; a malformed reply gets one corrective retry before the turn is given up. */
  const next = async (answerOnly: boolean): Promise<Step[]> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const completion = await generate(answerOnly);
      const parsed = stepsOf(style, completion);
      if (!parsed.some((step) => step.kind === "malformed")) return parsed;
      transcript.push(
        { role: "assistant", content: completion.text || "(nothing)" },
        { role: "user", content: style === "json" ? RETRY_JSON : RETRY_NATIVE },
      );
    }
    return [{ kind: "malformed" }];
  };
  return next;
}

function toolRunner({
  timers,
  toolTimeoutMs,
  onStep,
}: Pick<AgentLoopOptions, "timers" | "onStep"> & { toolTimeoutMs: number }) {
  const runTool = async (
    tool: AgentTool,
    args: Parameters<AgentTool["run"]>[0],
  ): Promise<AgentToolResult> => {
    const name = tool.name;
    onStep({ name, sentence: tool.sentence(args), phase: "started" });
    let result: AgentToolResult;
    try {
      result = await withTimeout(
        Promise.resolve().then(() => tool.run(args)),
        toolTimeoutMs,
        timers,
        () => undefined,
      );
    } catch (error) {
      result = {
        ok: false,
        sentence:
          error instanceof StepTimeout
            ? `${name} took too long`
            : error instanceof Error
              ? error.message
              : String(error),
      };
    }
    onStep({
      name,
      sentence: result.sentence,
      phase: result.ok ? "finished" : "failed",
    });
    return result;
  };
  return runTool;
}

/** Bookkeeping is synchronous. A rejected call still uses a step but never waits for the UI. */
function planCalls(tools: readonly AgentTool[]) {
  let lastCall = "";
  let repeats = 0;
  const prepare = (step: Extract<Step, { kind: "call" }>) => {
    const call = JSON.stringify({ tool: step.name, args: step.args });
    const tool = tools.find((candidate) => candidate.name === step.name);
    repeats = call === lastCall ? repeats + 1 : 0;
    lastCall = call;
    if (repeats >= MAX_REPEATS) {
      // A small model can get stuck asking for the same thing; the third time it is told instead of obeyed.
      return {
        call,
        problem: `You already did exactly that ${repeats} times. Do not repeat it.`,
      } as const;
    }
    if (!tool) {
      return {
        call,
        problem: `There is no tool "${step.name}". The tools are: ${tools.map((candidate) => candidate.name).join(", ")}, ${ANSWER_TOOL}.`,
      } as const;
    }
    const coerced = coerceArgs(tool, step.args);
    if (!coerced.ok)
      return { call, problem: `Not done: ${coerced.error}.` } as const;
    return { call, tool, args: coerced.args } as const;
  };
  return { prepare, answerOnly: () => repeats >= MAX_REPEATS };
}

function trackChecklist(
  checklist: readonly AgentChecklistItem[],
  tools: readonly AgentTool[],
  transcript: LlmMessage[],
) {
  /** The tools that ran, in order, and the parts the model has already been reminded of. */
  const called: string[] = [];
  const reminded = new Set<AgentChecklistItem>();
  /** The tools of a part that this desktop has, as the reminder names them. */
  const hint = (item: AgentChecklistItem): string => {
    const names = item.tools.filter((name) =>
      tools.some((tool) => tool.name === name),
    );
    return names.length === 0 ? "the tool" : names.slice(0, 2).join(" or ");
  };
  const remind = (
    step: Extract<Step, { kind: "answer" }>,
    answerOnly: boolean,
  ) => {
    // Each part is asked for once: a model that still will not do it has its answer taken.
    const missing = missingParts(checklist, called).find(
      (item) => !reminded.has(item),
    );
    if (!missing || answerOnly) return false;
    reminded.add(missing);
    transcript.push(
      {
        role: "assistant",
        content: JSON.stringify({
          tool: ANSWER_TOOL,
          args: { text: step.text },
        }),
      },
      {
        role: "user",
        content: `Not finished: you have not done "${missing.part}" yet. Call ${hint(missing)} for it now; ${ANSWER_TOOL} comes after.`,
      },
    );
    return true;
  };
  return { called, remind };
}

function observe(
  tool: AgentTool,
  result: AgentToolResult,
  called: string[],
  done: string[],
) {
  called.push(tool.name);
  if (result.ok) done.push(result.sentence);
  return `${result.ok ? "Done" : "Failed"}: ${result.observation ?? result.sentence}`;
}

function wrapUp(last: Step | undefined, done: string[], maxSteps: number) {
  return last?.kind === "answer" && last.text.trim() !== ""
    ? last.text.trim()
    : summary(done, `I stopped after ${maxSteps} steps.`);
}

function initialTranscript(style: AgentLoopStyle, options: AgentLoopOptions) {
  // web-llm takes no system prompt next to native `tools`, so there the instructions lead the first request.
  const transcript: LlmMessage[] =
    style === "json"
      ? [{ role: "system", content: options.system }, ...options.messages]
      : options.messages.map((message, index) =>
          index === 0
            ? { ...message, content: `${options.system}\n\n${message.content}` }
            : message,
        );
  return transcript;
}

/** Keep step accounting, checklist progress and the outcome summary together. */
function turnProgress(
  transcript: LlmMessage[],
  {
    checklist,
    tools,
    maxSteps,
  }: {
    checklist: readonly AgentChecklistItem[];
    tools: readonly AgentTool[];
    maxSteps: number;
  },
) {
  const done: string[] = [];
  let steps = 0;
  const outcome = (text: string, stopped: AgentStopReason): AgentOutcome => ({
    text,
    steps,
    stopped,
  });
  const cancelled = () => outcome(summary(done, CANCELLED_REPLY), "cancelled");

  const { called, remind } = trackChecklist(checklist, tools, transcript);
  const { prepare, answerOnly } = planCalls(tools);

  const record = (name: string, call: string, observation: string) => {
    steps += 1;
    transcript.push(
      { role: "assistant", content: call },
      {
        role: "user",
        content: `Result of ${name}: ${clip(observation)}\n${NEXT}`,
      },
    );
  };

  // Inspect one step synchronously. Only tools that actually run need to wait for the desktop.
  const inspect = (step: Step) => {
    if (step.kind === "malformed")
      return {
        kind: "stop",
        outcome: outcome(summary(done, CONFUSED_REPLY), "confused"),
      } as const;
    if (step.kind === "answer") {
      if (!remind(step, answerOnly()))
        return {
          kind: "stop",
          outcome: outcome(
            step.text.trim() || summary(done, "Done!"),
            "answered",
          ),
        } as const;
      steps += 1;
      return { kind: "retry" } as const;
    }
    const action = prepare(step);
    if (action.problem !== undefined) {
      record(step.name, action.call, action.problem);
      return { kind: "retry" } as const;
    }
    return { kind: "tool", name: step.name, ...action } as const;
  };

  return {
    hasSteps: () => steps < maxSteps,
    thinking: () =>
      steps === 0 ? "Thinking" : `Thinking (step ${steps + 1} of ${maxSteps})`,
    answerOnly,
    inspect,
    observe: (tool: AgentTool, result: AgentToolResult) =>
      observe(tool, result, called, done),
    record,
    cancelled,
    cap: (last: Step | undefined) =>
      outcome(wrapUp(last, done, maxSteps), "step-cap"),
    timeout: () => outcome(summary(done, TIMEOUT_REPLY), "timeout"),
  };
}
export async function runAgentLoop(
  options: AgentLoopOptions,
): Promise<AgentOutcome> {
  const {
    style,
    complete,
    tools,
    signal,
    onStep,
    onProgress,
    timers,
    settle = () => Promise.resolve(),
    maxSteps = MAX_AGENT_STEPS,
    checklist = [],
    generationTimeoutMs = GENERATION_TIMEOUT_MS,
    toolTimeoutMs = TOOL_TIMEOUT_MS,
  } = options;
  const transcript = initialTranscript(style, options);
  const next = completionReader(transcript, {
    style,
    complete,
    tools,
    signal,
    timers,
    generationTimeoutMs,
  });
  const runTool = toolRunner({ timers, toolTimeoutMs, onStep });
  const turn = turnProgress(transcript, { checklist, tools, maxSteps });
  // Native responses can contain several calls. Keep processing those calls before requesting another turn.
  let batch: Step[] = [];
  let cursor = 0;
  try {
    while (turn.hasSteps()) {
      if (signal.aborted) return turn.cancelled();
      const step = batch[cursor++];
      if (!step) {
        onProgress(turn.thinking());
        batch = await next(turn.answerOnly());
        cursor = 0;
        continue;
      }
      const action = turn.inspect(step);
      if (action.kind === "stop") return action.outcome;
      if (action.kind === "tool") {
        const result = await runTool(action.tool, action.args);
        const observation = turn.observe(action.tool, result);
        await settle();
        turn.record(action.name, action.call, observation);
      }
      if (signal.aborted) return turn.cancelled();
    }
    // Out of steps: one last reply that can only be an answer.
    onProgress("Wrapping up");
    transcript.push({ role: "user", content: WRAP_UP });
    const [last] = await next(true);
    if (signal.aborted) return turn.cancelled();
    return turn.cap(last);
  } catch (error) {
    if (signal.aborted) return turn.cancelled();
    if (error instanceof StepTimeout) return turn.timeout();
    throw error;
  }
}
