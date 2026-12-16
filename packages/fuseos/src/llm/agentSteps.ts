import { ANSWER_TOOL } from "../agenttools/agentTool";
import type { AgentLoopStyle, AgentCompletion } from "./agentLoop";

export type Step =
  | { kind: "call"; name: string; args: unknown }
  | { kind: "answer"; text: string }
  | { kind: "malformed" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The first balanced `{...}` in a reply, so JSON wrapped in prose or a code fence still parses. */
export function extractJsonObject(text: string): string | undefined {
  const start = text.indexOf("{");
  if (start < 0) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function stepOf(value: unknown): Step {
  if (!isRecord(value)) return { kind: "malformed" };
  // `{"tool","args"}` is the format asked for; `{"name","arguments"}` is what tool-trained models often write.
  const name = value.tool ?? value.name;
  const given = value.args ?? value.arguments ?? value.parameters ?? {};
  // Arguments as a JSON string are what OpenAI-style calls carry; any other string is the answer's own words.
  const args = typeof given === "string" ? (parseJson(given) ?? given) : given;
  if (typeof name !== "string" || name.trim() === "") {
    const answer = value.answer ?? value.text;
    return typeof answer === "string"
      ? { kind: "answer", text: answer }
      : { kind: "malformed" };
  }
  if (name === ANSWER_TOOL) {
    const text = isRecord(args) ? args.text : args;
    return typeof text === "string"
      ? { kind: "answer", text }
      : { kind: "malformed" };
  }
  return { kind: "call", name: name.trim(), args };
}

/**
 * One reply of a JSON-style model as a step. A reply with no JSON object at all is taken as the answer in
 * plain words (a model that just talks is not an error); an object that does not parse or has no tool is malformed.
 */
export function parseJsonSteps(text: string): Step[] {
  const trimmed = text.trim();
  if (!trimmed.includes("{"))
    return [
      trimmed === ""
        ? { kind: "malformed" }
        : { kind: "answer", text: trimmed },
    ];
  const candidate = extractJsonObject(trimmed);
  if (candidate === undefined) return [{ kind: "malformed" }];
  return [stepOf(parseJson(candidate))];
}

export function stepsOf(
  style: AgentLoopStyle,
  completion: AgentCompletion,
): Step[] {
  if (style === "json") return parseJsonSteps(completion.text);
  const calls = completion.toolCalls ?? [];
  if (calls.length === 0) {
    const text = completion.text.trim();
    return [text === "" ? { kind: "malformed" } : { kind: "answer", text }];
  }
  return calls.map((call) => {
    const args = parseJson(call.arguments || "{}");
    return args === undefined
      ? { kind: "malformed" }
      : { kind: "call", name: call.name, args };
  });
}
