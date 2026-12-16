import type { ActionsPage } from "../packages/fuse-telemetry/src/action-contracts.js";
import type { Dom } from "./dom.js";
import type { createWorkspaceApi } from "./api.js";
import type { WorkspaceDependencies } from "./workspace.js";
import type { MintedToken } from "./actions.js";
import type { MetricsFilters } from "./metrics.js";
import type { ActionItem } from "fuse-telemetry/contracts";
import {
  baseEventFields,
  type EventFilters,
} from "fuse-telemetry/explorer-contracts";
import { defaultDateRange } from "./model.js";
export const sections = [
  ["metrics", "Overview"],
  ["events", "Raw Events"],
  ["players", "Player Sessions"],
  ["sessions", "Playtest sessions"],
  ["reports", "Reports"],
  ["actions", "Action proposals"],
] as const;
type View = (typeof sections)[number][0];

export const isDefaultColumn = (key: string) =>
  key !== "accountId" && key !== "accountName";

export class WorkspaceState {
  readonly filters: MetricsFilters;
  readonly filterDraft: MetricsFilters;
  readonly actionDraft = { gameId: "", status: "" };
  keyboardMode = false;
  current: View = "metrics";
  canReviewPlaytests = false;
  selectedRecording: string | undefined;
  selectedReport: string | undefined;
  selectedOffset: number | undefined;
  actionStatus = "";
  actionGame = "";
  cursor: string | undefined;
  readonly tokens: MintedToken[] = [];
  content!: HTMLElement;
  toolbar!: HTMLElement;
  gameIds: string[] = [];
  eventFilters: EventFilters = { groups: [] };
  columns: string[] = baseEventFields.filter(isDefaultColumn);
  customColumns = false;
  availableFields: string[] = [...baseEventFields];
  readonly filterHistory: {
    eventFilters: EventFilters;
    columns: string[];
    customColumns: boolean;
    filters: MetricsFilters;
    filterDraft: MetricsFilters;
    view: View;
  }[] = [];
  actionsPage: ActionsPage | undefined;
  activeLoad: Promise<void> = Promise.resolve();
  constructor(deps: WorkspaceDependencies) {
    this.filters = {
      period: "day",
      ...defaultDateRange(deps.now()),
      gameId: "",
    };
    this.filterDraft = { ...this.filters };
  }
  remember() {
    this.filterHistory.push({
      eventFilters: structuredClone(this.eventFilters),
      columns: [...this.columns],
      customColumns: this.customColumns,
      filters: { ...this.filters },
      filterDraft: { ...this.filterDraft },
      view: this.current,
    });
    if (this.filterHistory.length > 40) this.filterHistory.shift();
  }
}

export interface WorkspaceContext {
  dom: Dom;
  api: ReturnType<typeof createWorkspaceApi>;
  deps: WorkspaceDependencies;
  state: WorkspaceState;
  main: HTMLElement;
  root: HTMLElement;
  shell(): void;
  load(): Promise<void>;
  retryLoad(): void;
  isCurrent(signal: AbortSignal): boolean;
  failure(
    error: unknown,
    target: HTMLElement,
    retry: () => void,
    current?: () => boolean,
  ): void;
  openIssue(item: ActionItem, draft?: { title: string; body: string }): void;
}
