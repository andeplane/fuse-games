import { AssistantDepsContext } from "../assistant/assistantDepsContext";
import {
  AssistantOptionsStoreContext,
  MemoryAssistantOptionsStore,
} from "../assistant/assistantOptionsStore";
import type { SystemProbe } from "../controlpanel/systemInfo";
import { SystemProbeContext } from "../controlpanel/systemProbeContext";
import type { LlmDeps } from "../llm/llmDepsContext";
import { LlmDepsContext } from "../llm/llmDepsContext";
import { MemoryModelCache } from "../llm/modelCache";
import type { System32Deps } from "../system32/system32Deps";
import { MemoryScheduler, System32DepsContext } from "../system32/system32Deps";
import type { TestAssistantDeps } from "./assistantDeps";
import { createTestAssistantDeps } from "./assistantDeps";
import type { FakeEngineFactory } from "./llmEngine";
import { createFakeEngineFactory } from "./llmEngine";
import { provider } from "./testProvider";
export const TEST_SYSTEM_PROBE: SystemProbe = {
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  platform: "MacIntel",
  language: "en-GB",
  hasWebGpu: true,
  screen: { width: 1920, height: 1080 },
  storageAvailable: true,
};

export type AssistantOptions = {
  /** Defaults to the fake chat, manual timers and the tiny frame table. */
  assistantDeps?: TestAssistantDeps;
  /** Defaults to a fresh store, i.e. a first visit: the greeting shows. */
  assistantOptions?: MemoryAssistantOptionsStore;
  systemProbe?: SystemProbe;
  /** Defaults to the fake engine factory (no download, no worker) and an empty in-memory model cache. */
  llmDeps?: Partial<LlmDeps>;
  /** Defaults to a hand-stepped scheduler and no demo, so nothing folds unless a test asks. */
  system32Deps?: Partial<System32Deps>;
};
export function createAssistantFixture(options: AssistantOptions) {
  const assistantDeps = options.assistantDeps ?? createTestAssistantDeps();
  const assistantOptions =
    options.assistantOptions ?? new MemoryAssistantOptionsStore();
  const systemProbe = options.systemProbe ?? TEST_SYSTEM_PROBE;
  const system32Deps: System32Deps = {
    scheduler: new MemoryScheduler(),
    ...options.system32Deps,
  };
  const llmFactory: FakeEngineFactory = createFakeEngineFactory();
  const modelCache = new MemoryModelCache();
  const llmDeps: LlmDeps = {
    createEngine: llmFactory.createEngine,
    modelCache,
    ...options.llmDeps,
  };
  return {
    assistantDeps,
    assistantOptions,
    llmFactory,
    modelCache,
    system32DepsProviders: [provider(System32DepsContext, system32Deps)],
    assistantDepsProviders: [
      provider(AssistantDepsContext, assistantDeps),
      provider(AssistantOptionsStoreContext, assistantOptions),
      provider(SystemProbeContext, () => systemProbe),
      provider(LlmDepsContext, llmDeps),
    ],
  };
}
