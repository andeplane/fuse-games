import { useCallback, useEffect, useMemo, useRef } from "react";
import type { DesktopUi } from "../desktop/desktopUiContext";
import type { FuseGameRegistry } from "../fusegames/registry";
import type { AppState } from "../state/appState";
import type { AssistantDeps } from "./assistantDepsContext";
import { fromMarkerTool } from "../agenttools/agentTool";
import { requestChecklist } from "../llm/intent";
import { buildAgentPrompt, buildSystemPrompt } from "../llm/systemPrompt";
import type { ToolCallEvent } from "../llm/tools";
import { useRegisteredAssistantTools } from "./assistantToolsContext";
import { useDesktopTools } from "./desktopTools";
/** Marker tools of windows that a typed tool already covers in the agent loop (Notepad++'s `[edit:<path>]`: `edit_file`). */
export const SUPERSEDED_IN_AGENT: readonly string[] = ["edit"];
export function useAssistantChat({
  state,
  games,
  deps,
  assistantDispatch,
}: {
  state: AppState;
  games: FuseGameRegistry;
  deps: AssistantDeps;
  assistantDispatch: DesktopUi["assistantDispatch"];
}) {
  const getAppContext = useCallback(
    () =>
      `FuseOS desktop. Games installed: ${games.games.map((game) => game.name).join(", ") || "none"}. Windows open: ${state.windows.map((window) => window.kind).join(", ") || "none"}.`,
    [games, state.windows],
  );
  const desktopTools = useDesktopTools();
  const registeredTools = useRegisteredAssistantTools();
  const tools = useMemo(
    () => [...desktopTools.tools, ...registeredTools],
    [desktopTools.tools, registeredTools],
  );
  // A small model is told about a few markers only; its context is short.
  const getSystemPrompt = useCallback(
    () =>
      buildSystemPrompt(desktopTools.prompt, [
        ...desktopTools.promptTools,
        ...registeredTools,
      ]),
    [desktopTools.prompt, desktopTools.promptTools, registeredTools],
  );
  const agentLoop = useMemo(() => {
    const agentTools = [
      ...desktopTools.agentTools,
      ...registeredTools
        .filter((tool) => !SUPERSEDED_IN_AGENT.includes(tool.name))
        .map(fromMarkerTool),
    ];
    return {
      tools: agentTools,
      getPrompt: () => buildAgentPrompt(desktopTools.prompt, agentTools),
      timers: { setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout },
      // The rules know what "open Paint and play music" comes to; the loop holds the model to both halves.
      checklist: (request: string) =>
        requestChecklist(request, desktopTools.intents),
    };
  }, [
    desktopTools.agentTools,
    desktopTools.prompt,
    desktopTools.intents,
    registeredTools,
    deps,
  ]);
  const onToolCall = useCallback(
    (event: ToolCallEvent) =>
      assistantDispatch({
        type: "toolCall",
        report: { ...event, origin: "chat" },
      }),
    [assistantDispatch],
  );
  const chat = deps.useChat({
    getAppContext,
    getSystemPrompt,
    tools,
    onToolCall,
    agent: agentLoop,
  });
  // The model is downloading or loading: the character processes until the first token.
  const wasLoading = useRef(false);
  useEffect(() => {
    const loading = chat.progress !== null && chat.progress !== "Thinking";
    if (loading && !wasLoading.current)
      assistantDispatch({ type: "chatLoading" });
    wasLoading.current = loading;
  }, [chat.progress, assistantDispatch]);
  return { chat, tools };
}
