import type { WorkspaceContext } from "./workspace-state.js";
import type { WorkspaceToolbar } from "./workspace-toolbar.js";
import { sections } from "./workspace-state.js";
import { isEventFilters } from "fuse-telemetry/explorer-contracts";

function controlLabel(element: HTMLElement) {
  if (
    element.closest(
      ".workspace-assistant,.token-tools,.issue-composer,[hidden]",
    ) ||
    (element.closest("details:not([open])") && element.tagName !== "SUMMARY") ||
    element.hidden ||
    element.matches(":disabled")
  )
    return;
  const label =
    element.closest("label")?.querySelector(".field-label")?.textContent ??
    element.getAttribute("aria-label") ??
    element.textContent ??
    "";
  if (/sign (?:in|out)|connect github|credential|publish/i.test(label)) return;
  return label;
}

export class WorkspaceTools {
  constructor(
    private readonly context: WorkspaceContext,
    private readonly controls: WorkspaceToolbar,
  ) {}
  private controlSequence = 0;
  private readonly screenControls = new Map<string, HTMLElement>();

  private captureControls(main: HTMLElement) {
    this.screenControls.clear();
    const controls: { id: string; label: string; value?: string }[] = [];
    for (const element of main.querySelectorAll<HTMLElement>(
      "button,input,select,summary",
    )) {
      const label = controlLabel(element);
      if (label === undefined) continue;
      if (!element.dataset.agentControl)
        element.dataset.agentControl = `control-${++this.controlSequence}`;
      const id = element.dataset.agentControl;
      this.screenControls.set(id, element);
      controls.push({
        id,
        label: label.trim().slice(0, 120),
        ...("value" in element
          ? { value: String(element.value).slice(0, 200) }
          : {}),
      });
    }
    return controls;
  }

  readonly screen = (includeControls = true): string => {
    const { state, main } = this.context;
    const controls = this.captureControls(main);
    const clone = main.cloneNode(true) as HTMLElement;
    for (const element of clone.querySelectorAll(
      ".workspace-assistant, .token-tools, .issue-composer",
    ))
      element.remove();
    return JSON.stringify({
      view: state.current,
      dates: { from: state.filters.from, to: state.filters.to },
      gameId: state.filters.gameId,
      filters: state.eventFilters,
      columns: state.columns,
      availableFields: state.availableFields,
      ...(includeControls ? { controls: controls.slice(0, 30) } : {}),
      visible: (clone.innerText || clone.textContent || "").slice(0, 3000),
    }).slice(0, 8000);
  };
  private applyToolFilters(args: Record<string, unknown>) {
    const { state, load } = this.context;
    const { from, to, gameId, filters: next } = args;
    if (
      typeof from !== "string" ||
      typeof to !== "string" ||
      typeof gameId !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
      (gameId && !state.gameIds.includes(gameId)) ||
      !isEventFilters(next)
    )
      throw new Error();
    state.remember();
    Object.assign(state.filters, { from, to, gameId });
    Object.assign(state.filterDraft, state.filters);
    state.eventFilters = next;
    this.controls.buildToolbar();
    return load();
  }
  private applyToolColumns(keys: unknown) {
    const { state, shell, load } = this.context;
    if (
      !Array.isArray(keys) ||
      keys.length > 24 ||
      !keys.every(
        (key): key is string =>
          typeof key === "string" && state.availableFields.includes(key),
      )
    )
      throw new Error();
    state.remember();
    state.columns = [...new Set(["kind", ...keys])];
    state.customColumns = true;
    if (state.current !== "events") {
      state.current = "events";
      shell();
    }
    return load();
  }
  private toolControl(id: unknown) {
    const { main } = this.context;
    const control =
      typeof id === "string" ? this.screenControls.get(id) : undefined;
    if (!control || !main.contains(control)) throw new Error();
    return control;
  }
  private fillToolControl(id: unknown, value: unknown) {
    const { deps } = this.context;
    const control = this.toolControl(id);
    if (
      typeof value !== "string" ||
      value.length > 200 ||
      (control.tagName !== "INPUT" && control.tagName !== "SELECT")
    )
      throw new Error();
    (control as HTMLInputElement | HTMLSelectElement).value = value;
    const Event = deps.document.defaultView?.Event;
    if (!Event) return;
    control.dispatchEvent(new Event("input", { bubbles: true }));
    control.dispatchEvent(new Event("change", { bubbles: true }));
  }
  private prepareToolIssue(args: Record<string, unknown>) {
    const { state, openIssue } = this.context;
    const { actionId, title, body } = args;
    if (
      typeof actionId !== "string" ||
      typeof title !== "string" ||
      typeof body !== "string" ||
      title.length > 140 ||
      body.length > 6000
    )
      throw new Error();
    const item = state.actionsPage?.actions.find(
      (item) => item.id === actionId,
    );
    if (!item) throw new Error();
    openIssue(item, { title, body });
  }
  private navigate(args: Record<string, unknown>) {
    const { state, shell, load } = this.context;
    const section = sections.find(([id]) => id === args.view);
    if (!section) throw new Error();
    state.current = section[0];
    state.selectedRecording = undefined;
    state.cursor = undefined;
    shell();
    return load();
  }

  private playRecording(args: Record<string, unknown>) {
    const { state, shell, load } = this.context;
    if (
      typeof args.recordingId !== "string" ||
      !/^[A-Za-z0-9_-]{1,160}$/.test(args.recordingId)
    )
      throw new Error();
    state.current = "sessions";
    state.selectedRecording = args.recordingId;
    shell();
    return load();
  }

  private selectVisit(args: Record<string, unknown>) {
    if (typeof args.player !== "string" || typeof args.sessionId !== "string")
      throw new Error();
    return this.controls.selectSession(args.player, args.sessionId);
  }

  readonly executeTool = async (
    name: string,
    args: Record<string, unknown>,
  ): Promise<unknown> => {
    const { load } = this.context;
    switch (name) {
      case "navigate":
        await this.navigate(args);
        break;
      case "set_filters":
        await this.applyToolFilters(args);
        break;
      case "set_columns":
        await this.applyToolColumns(args.columns);
        break;
      case "select_session":
        await this.selectVisit(args);
        break;
      case "open_recording":
        await this.playRecording(args);
        break;
      case "refresh":
        await load();
        break;
      case "click_control":
        this.toolControl(args.id).click();
        await this.context.state.activeLoad;
        break;
      case "fill_control":
        this.fillToolControl(args.id, args.value);
        await this.context.state.activeLoad;
        break;
      case "prepare_issue":
        this.prepareToolIssue(args);
        break;
      case "inspect_screen":
        break;
      default:
        throw new Error();
    }
    return this.screen(false);
  };
}
