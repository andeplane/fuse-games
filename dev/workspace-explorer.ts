import type { WorkspaceContext } from "./workspace-state.js";
import type { WorkspaceToolbar } from "./workspace-toolbar.js";
import { isDefaultColumn } from "./workspace-state.js";
import type { MetricsResponse } from "fuse-telemetry/contracts";
import { WorkspaceError } from "./api.js";
import { metricsQuery } from "./metrics.js";
import {
  baseEventFields,
  type ExplorerResult,
  type EventConstraint,
} from "fuse-telemetry/explorer-contracts";
import { constrain } from "./filters.js";
import { renderEvents, renderPlayerSessions } from "./events.js";
import { renderOverview } from "./overview.js";

export class WorkspaceExplorer {
  constructor(
    private readonly context: WorkspaceContext,
    private readonly controls: WorkspaceToolbar,
  ) {}
  private queryEvents(
    signal: AbortSignal,
    from = this.context.state.filters.from,
    after?: string,
  ): Promise<ExplorerResult> {
    const { api, state } = this.context;
    return api.json<ExplorerResult>("/api/dev/events", signal, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: state.filters.to,
        gameId: state.filters.gameId,
        filters: state.eventFilters,
        ...(after ? { cursor: after } : {}),
      }),
    });
  }
  private showExplorerResult(result: ExplorerResult, signal: AbortSignal) {
    const { dom, state, isCurrent } = this.context;
    const { button } = dom;
    if (!isCurrent(signal)) return;
    if (state.current === "players") {
      state.content.replaceChildren(
        renderPlayerSessions(
          dom,
          result,
          this.controls.addFilter,
          (player, session, accountId) => {
            void this.controls.selectSession(player, session, accountId);
          },
        ),
      );
    } else {
      const updateColumns = (next: string[]) => {
        state.remember();
        state.columns = next;
        state.customColumns = true;
        this.showExplorerResult(result, signal);
        this.controls.refreshToolbar();
      };
      const selectedSession = state.eventFilters.groups
        .flat()
        .find(
          (rule) => rule.field === "sessionId" && rule.operator === "eq",
        )?.value;
      state.content.replaceChildren(
        renderEvents(
          dom,
          result,
          state.columns,
          updateColumns,
          this.controls.addFilter,
          typeof selectedSession === "string" ? selectedSession : undefined,
        ),
      );
    }
    const nextCursor = result.nextCursor;
    if (!nextCursor) return;
    const older = button("Load older events", () => {
      older.disabled = true;
      void this.loadOlderEvents(nextCursor, signal);
    });
    state.content.append(older);
  }
  private async loadOlderEvents(after: string, signal: AbortSignal) {
    const { state, isCurrent, failure, retryLoad } = this.context;
    try {
      const next = await this.queryEvents(signal, state.filters.from, after);
      if (!isCurrent(signal)) return;
      state.availableFields = [
        ...new Set([...state.availableFields, ...next.fields]),
      ];
      this.showExplorerResult(next, signal);
    } catch (error) {
      if (isCurrent(signal)) failure(error, state.content, retryLoad);
    }
  }
  private readonly drillIntoEvents = (rule?: EventConstraint) => {
    const { state, shell, load } = this.context;
    state.remember();
    state.current = "events";
    if (rule) state.eventFilters = constrain(state.eventFilters, rule);
    shell();
    void load();
  };
  private canUseSummary() {
    const { state, deps } = this.context;
    // Monthly summaries cover the whole aligned month. A historical mid-month
    // end date needs raw events so later days cannot leak into its MAU.
    const completeMonth =
      new Date(
        Date.parse(`${state.filters.to}T00:00:00Z`) + 86400_000,
      ).getUTCDate() === 1;
    return (
      !state.eventFilters.groups.length &&
      (state.filters.to === deps.now().toISOString().slice(0, 10) ||
        completeMonth)
    );
  }

  private activeBrowsers(signal: AbortSignal) {
    const { state, api } = this.context;
    const readActivity = (period: "day" | "month") =>
      api.json<MetricsResponse>(
        metricsQuery({
          ...state.filters,
          period,
          from: state.filters.to,
          to: state.filters.to,
        }),
        signal,
      );
    return Promise.allSettled([readActivity("day"), readActivity("month")]);
  }

  private visitorCount(response: PromiseSettledResult<MetricsResponse>) {
    return response.status === "fulfilled"
      ? response.value.series?.at(-1)?.users
      : undefined;
  }

  private activeCounts(
    day: PromiseSettledResult<MetricsResponse>,
    month: PromiseSettledResult<MetricsResponse>,
  ) {
    const daily = this.visitorCount(day);
    const monthly = this.visitorCount(month);
    if (Number.isSafeInteger(daily) && Number.isSafeInteger(monthly))
      return { daily: daily!, monthly: monthly! };
    return undefined;
  }

  private truncatedMonth(error: unknown, data: ExplorerResult) {
    if (error instanceof WorkspaceError && error.status === 422)
      return { ...data, truncated: true };
    throw error;
  }

  private async loadOverview(data: ExplorerResult, signal: AbortSignal) {
    const { dom, state, isCurrent } = this.context;
    const activeCounts = this.canUseSummary()
      ? this.activeCounts(...(await this.activeBrowsers(signal)))
      : undefined;

    let month = data;
    if (!activeCounts) {
      const monthFrom = `${state.filters.to.slice(0, 7)}-01`;
      if (state.filters.from <= monthFrom) {
        const monthStart = Date.parse(`${monthFrom}T00:00:00Z`);
        month = {
          ...data,
          events: data.events.filter((event) => event.occurredAt >= monthStart),
        };
      } else {
        try {
          month = await this.queryEvents(signal, monthFrom);
        } catch (error) {
          month = this.truncatedMonth(error, data);
        }
      }
    }
    if (!isCurrent(signal)) return;
    state.content.replaceChildren(
      renderOverview(
        dom,
        data,
        month,
        state.filters.from,
        state.filters.to,
        this.drillIntoEvents,
        activeCounts,
      ),
    );
  }
  async loadExplorer(signal: AbortSignal) {
    const { state, isCurrent } = this.context;
    const data = await this.queryEvents(signal);
    if (!isCurrent(signal)) return;
    state.availableFields = [...new Set([...baseEventFields, ...data.fields])];
    if (!state.customColumns)
      state.columns = [
        ...new Set(
          [...baseEventFields, ...data.commonFields].filter(isDefaultColumn),
        ),
      ].slice(0, 24);
    if (state.current === "metrics") {
      await this.loadOverview(data, signal);
      if (!isCurrent(signal)) return;
    } else {
      this.showExplorerResult(data, signal);
    }
    this.controls.refreshToolbar();
  }
}
