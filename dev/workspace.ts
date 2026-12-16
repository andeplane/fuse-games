import { createWorkspaceApi, type WorkspaceTransport } from "./api.js";
import { createDom } from "./dom.js";
import { createAssistant } from "./assistant.js";
import { issueComposer } from "./github.js";
import type { ActionItem } from "fuse-telemetry/contracts";

import { createPrivateMedia, type PrivateMedia } from "./private-media.js";
import {
  WorkspaceState,
  sections,
  type WorkspaceContext,
} from "./workspace-state.js";
import { WorkspaceExplorer } from "./workspace-explorer.js";
import { WorkspaceAccess } from "./workspace-access.js";
import { WorkspaceToolbar } from "./workspace-toolbar.js";
import { WorkspaceReports } from "./workspace-reports.js";
import { WorkspaceTools } from "./workspace-tools.js";

export interface WorkspaceAccount {
  ready(): Promise<void>;
  watch(listener: (account: { name: string } | undefined) => void): () => void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  reauthenticate?(): Promise<void>;
  connectGithub?(): Promise<string>;
  failure(error: unknown): string;
}
export interface WorkspaceDependencies {
  document: Document;
  account: WorkspaceAccount;
  transport: WorkspaceTransport;
  now(): Date;
  gamesUrl: string;
}

interface WorkspaceViews {
  explorer: WorkspaceExplorer;
  reports: WorkspaceReports;
}

function requestView(
  { explorer, reports }: WorkspaceViews,
  state: WorkspaceState,
  signal: AbortSignal,
  media: PrivateMedia,
) {
  if (
    state.current === "metrics" ||
    state.current === "events" ||
    state.current === "players"
  )
    return explorer.loadExplorer(signal);
  if (state.selectedRecording)
    return reports.loadRecording(state.selectedRecording, signal, media);
  if (state.current === "sessions") return reports.loadSessions(signal);
  if (state.current === "reports") return reports.loadReports(signal, media);
  return reports.loadActions(signal);
}

async function loadView(
  context: WorkspaceContext,
  views: WorkspaceViews,
  cancel: () => AbortSignal,
) {
  const { state, dom, api, isCurrent, failure, retryLoad } = context;
  const { node } = dom;
  const signal = cancel();
  state.content.replaceChildren(
    node("p", "loading-state", "Loading private data…"),
  );
  state.content.setAttribute("aria-busy", "true");
  const media = createPrivateMedia(api, signal, failure);
  try {
    await requestView(views, state, signal, media);
  } catch (error) {
    if (isCurrent(signal)) failure(error, state.content, retryLoad);
  } finally {
    if (isCurrent(signal)) state.content.setAttribute("aria-busy", "false");
  }
}

export function mountWorkspace(
  root: HTMLElement,
  deps: WorkspaceDependencies,
): () => void {
  const dom = createDom(deps.document);
  const { node, button } = dom;
  const api = createWorkspaceApi(deps.transport);
  const header = node("header", "workspace-header");
  const brand = node("a", "brand", "FUSE GAMES");
  brand.href = deps.gamesUrl;
  const title = node("h1", "", "Developer workspace");
  const identity = node("div", "identity");
  header.append(brand, title, identity);
  const main = node("main", "workspace");
  main.id = "workspace";
  main.tabIndex = -1;
  root.replaceChildren(header, main);

  const state = new WorkspaceState(deps);
  let controller = new AbortController();
  let disposed = false;
  const cancel = () => {
    controller.abort();
    controller = new AbortController();
    return controller.signal;
  };
  const isCurrent = (signal: AbortSignal) => !disposed && !signal.aborted;
  const context: WorkspaceContext = {
    root,
    dom,
    deps,
    api,
    state,
    main,
    shell,
    load,
    isCurrent,
    openIssue,
    retryLoad,
    failure: (...args) => access.failure(...args),
  };
  const controls = new WorkspaceToolbar(context);
  const { undoKey, pointerMode } = controls;
  root.addEventListener("keydown", undoKey);
  root.addEventListener("pointerdown", pointerMode);
  const tools = new WorkspaceTools(context, controls);
  const assistant = createAssistant(dom, api, tools.executeTool, tools.screen);
  const access = new WorkspaceAccess(context, identity, assistant, cancel);
  const { failure } = access;
  const views = {
    explorer: new WorkspaceExplorer(context, controls),
    reports: new WorkspaceReports(context),
  };
  function openIssue(
    item: ActionItem,
    draft?: { title: string; body: string },
  ) {
    state.content.querySelector(".issue-composer")?.remove();
    const composer = issueComposer(
      dom,
      api,
      controller.signal,
      item,
      () => composer.remove(),
      draft,
    );
    state.content.prepend(composer);
    composer.focus();
    composer.scrollIntoView?.({ block: "start" });
  }
  function shell() {
    const focusKey = state.keyboardMode
      ? ((deps.document.activeElement as HTMLElement | null)?.dataset
          .focusKey ?? `nav-${state.current}`)
      : undefined;
    identity.replaceChildren(
      node("span", "", access.accountName),
      button("Sign out", () => {
        void deps.account
          .signOut()
          .catch((error) => failure(error, state.content, () => shell()));
      }),
    );
    const navigation = node("nav", "workspace-nav");
    navigation.setAttribute("aria-label", "Developer sections");
    for (const [id, text] of sections) {
      const tab = button(text, () => {
        state.current = id;
        state.selectedRecording = undefined;
        state.selectedReport = undefined;
        state.selectedOffset = undefined;
        state.cursor = undefined;
        shell();
        void load();
      });
      tab.setAttribute("aria-current", state.current === id ? "page" : "false");
      tab.dataset.focusKey = `nav-${id}`;
      navigation.append(tab);
    }
    state.toolbar = node("div", "toolbar");
    state.content = node("div", "view-content");
    state.content.setAttribute("aria-live", "polite");
    state.content.setAttribute("aria-atomic", "false");
    main.replaceChildren(
      navigation,
      assistant.element,
      state.toolbar,
      state.content,
    );
    controls.buildToolbar();
    if (focusKey) controls.focusControl(focusKey);
  }
  function load(): Promise<void> {
    state.activeLoad = loadView(context, views, cancel);
    return state.activeLoad;
  }
  function retryLoad() {
    void load();
  }
  const unwatch = access.watch(() => disposed);
  return () => {
    disposed = true;
    root.removeEventListener("keydown", undoKey);
    root.removeEventListener("pointerdown", pointerMode);
    assistant.clear();
    controller.abort();
    unwatch();
    root.replaceChildren();
  };
}
