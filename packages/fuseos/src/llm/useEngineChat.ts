import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { runAgentLoop } from "./agentLoop";
import type {
  ChatBackend,
  ChatEngine,
  ChatHandle,
  ChatMessage,
  ChatOptions,
  LlmMessage,
} from "./llmChat";
import type { ToolCallEvent } from "./tools";
import { parseToolMarkers, runToolCalls, visibleReplyText } from "./tools";

/** How many earlier lines a model sees; the small models have a 4k context and the desktop prompt takes some. */
export const HISTORY_LINES = 8;

/** A turn of the event loop, long enough for React to commit what a tool dispatched. */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

type ChatSession = {
  controller: { current: AbortController | null };
  history: { current: ChatMessage[] };
  seq: { current: number };
  latest: { current: ChatOptions };
  replace: (messages: ChatMessage[]) => void;
  setProgress: (progress: string | null) => void;
  setError: (error: string | null) => void;
  setStreaming: (value: boolean) => void;
  setBackend: (backend: ChatBackend) => void;
  engine: ChatEngine;
};
function startReply(
  text: string,
  abort: AbortController,
  {
    history,
    seq,
    latest,
    setProgress,
    setStreaming,
    setError,
    replace,
  }: ChatSession,
) {
  const nextId = () => {
    seq.current += 1;
    return `m${seq.current}`;
  };

  const tools = latest.current.tools ?? [];
  const earlier = history.current;
  const replyId = nextId();
  const patchReply = (patch: Partial<ChatMessage>) =>
    replace(
      history.current.map((message) =>
        message.id === replyId ? { ...message, ...patch } : message,
      ),
    );
  replace([
    ...earlier,
    { id: nextId(), role: "user", text },
    { id: replyId, role: "assistant", text: "", isStreaming: true },
  ]);
  setError(null);
  setStreaming(true);
  setProgress("Thinking");

  const system = [
    latest.current.getSystemPrompt?.(),
    `Current desktop: ${latest.current.getAppContext()}`,
  ]
    .filter((section) => section)
    .join("\n\n");
  const lines: LlmMessage[] = [
    ...earlier
      .filter((message) => message.text !== "")
      .slice(-HISTORY_LINES)
      .map((message) => ({ role: message.role, content: message.text })),
    { role: "user", content: text },
  ];

  const onProgress = (report: string) => {
    if (!abort.signal.aborted) setProgress(report);
  };
  const onToolCall = (event: ToolCallEvent) =>
    latest.current.onToolCall?.(event);
  const settle = latest.current.agent?.settle ?? nextTask;
  return {
    system,
    lines,
    abort,
    text,
    replyId,
    patchReply,
    tools,
    onProgress,
    onToolCall,
    settle,
  };
}

type Reply = ReturnType<typeof startReply>;
/** The agent loop, for a model that can drive it; false when the turn is the marker pipeline's after all. */
async function runAgent(
  { engine, latest, setProgress }: ChatSession,
  { abort, lines, text, onProgress, onToolCall, settle, patchReply }: Reply,
): Promise<boolean> {
  const agent = latest.current.agent;
  const style = engine.loopStyle?.() ?? "markers";
  if (style === "markers" || !agent || !engine.complete) return false;
  const complete = engine.complete.bind(engine);
  try {
    await engine.ready?.(onProgress);
    const outcome = await runAgentLoop({
      style,
      complete: (request) => complete({ ...request, onProgress }),
      tools: agent.tools,
      system: [
        agent.getPrompt(),
        `Current desktop: ${latest.current.getAppContext()}`,
      ].join("\n\n"),
      messages: lines,
      signal: abort.signal,
      onStep: onToolCall,
      onProgress,
      timers: agent.timers,
      settle,
      maxSteps: agent.maxSteps,
      checklist: agent.checklist?.(text),
    });
    patchReply({ text: outcome.text, isStreaming: false });
    setProgress(null);
    return true;
  } catch (caught) {
    // The model could not load: the engine has switched to the rules, which answer through `reply`.
    if (engine.loopStyle?.() === "markers" && !abort.signal.aborted)
      return false;
    throw caught;
  }
}

function finishReply(raw: string, { abort, tools, patchReply }: Reply) {
  const visible = visibleReplyText(raw, tools);
  const invocations = abort.signal.aborted ? [] : parseToolMarkers(raw, tools);
  patchReply({
    text:
      visible === "" && invocations.length === 0 && !abort.signal.aborted
        ? "..."
        : visible,
    isStreaming: false,
  });
  return invocations;
}

function failReply(
  { replace, history, setError }: ChatSession,
  { abort, tools, replyId, patchReply }: Reply,
  raw: string,
  caught: unknown,
) {
  if (!abort.signal.aborted)
    setError(
      caught instanceof Error ? caught.message : "Clippy could not answer.",
    );
  const visible = visibleReplyText(raw, tools);
  if (visible === "")
    replace(history.current.filter((message) => message.id !== replyId));
  else patchReply({ text: visible, isStreaming: false });
}

async function sendTurn(text: string, session: ChatSession) {
  const { engine, controller, setProgress, setStreaming, setBackend } = session;
  if (controller.current) return;
  const abort = new AbortController();
  controller.current = abort;
  const turn = startReply(text, abort, session);
  const { system, lines, onProgress, tools, patchReply, onToolCall, settle } =
    turn;
  let raw = "";
  try {
    if (await runAgent(session, turn)) return;
    const reply = engine.reply({
      system,
      messages: lines,
      signal: abort.signal,
      onProgress,
    });
    for await (const delta of reply) {
      if (abort.signal.aborted) break;
      raw += delta;
      setProgress(null);
      patchReply({ text: visibleReplyText(raw, tools, true) });
    }
    const invocations = finishReply(raw, turn);
    setProgress(null);
    if (invocations.length > 0)
      await runToolCalls(invocations, tools, onToolCall, settle);
  } catch (caught) {
    failReply(session, turn, raw, caught);
  } finally {
    // A new engine may have reset the chat meanwhile; only the turn that still owns it ends it.
    if (controller.current === abort) {
      setBackend(engine.backend());
      controller.current = null;
      setProgress(null);
      setStreaming(false);
    }
  }
}

/**
 * A `ChatHandle` over any `ChatEngine`: owns the conversation, streams the reply into the last message with the
 * tool markers hidden, then runs the tools the finished reply asked for. An engine whose model can drive the
 * agent loop (`loopStyle`) gets that instead: tool call, result, next tool call, until it answers.
 * Changing the engine starts a new chat.
 */
export function useEngineChat(
  engine: ChatEngine,
  options: ChatOptions,
): ChatHandle {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setStreaming] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [backend, setBackend] = useState<ChatBackend>(() => engine.backend());
  const controller = useRef<AbortController | null>(null);
  const history = useRef<ChatMessage[]>([]);
  const seq = useRef(0);
  const latest = useRef(options);
  latest.current = options;

  const replace = useCallback((next: ChatMessage[]) => {
    history.current = next;
    setMessages(next);
  }, []);

  useEffect(() => {
    controller.current?.abort();
    controller.current = null;
    replace([]);
    setError(null);
    setProgress(null);
    setStreaming(false);
    setBackend(engine.backend());
  }, [engine, replace]);

  const send = useCallback(
    (text: string) =>
      sendTurn(text, {
        controller,
        history,
        seq,
        latest,
        replace,
        setProgress,
        setStreaming,
        setError,
        setBackend,
        engine,
      }),
    [engine, replace],
  );

  const reset = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    replace([]);
    setError(null);
    setProgress(null);
    setStreaming(false);
  }, [replace]);

  const abort = useCallback(() => {
    controller.current?.abort();
  }, []);

  return useMemo(
    () => ({
      messages,
      send,
      isStreaming,
      progress,
      error,
      backend,
      reset,
      abort,
    }),
    [messages, send, isStreaming, progress, error, backend, reset, abort],
  );
}
