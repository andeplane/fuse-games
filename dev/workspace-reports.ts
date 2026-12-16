import type { WorkspaceContext } from "./workspace-state.js";
import type {
  RecordingsPage,
  ReportsPage,
  RecordingDetail,
  ReportView,
} from "fuse-telemetry/contracts";
import type { ActionsPage } from "../packages/fuse-telemetry/src/action-contracts.js";
import { WorkspaceError } from "./api.js";
import { githubConnection } from "./github.js";
import { renderActions, tokenTools } from "./actions.js";
import {
  recordingDetail,
  recordingList,
  reportArticle,
  type PlaytestReview,
  type PrivateMedia,
} from "./sessions.js";

export class WorkspaceReports {
  constructor(private readonly context: WorkspaceContext) {}
  private readonly openRecording = (
    id: string,
    reportId?: string,
    offsetMs?: number,
  ) => {
    const { state, shell, load } = this.context;
    state.current = "sessions";
    state.selectedRecording = id;
    state.selectedReport = reportId;
    state.selectedOffset = offsetMs;
    state.cursor = undefined;
    shell();
    void load();
  };
  private pagination(nextCursor: string | undefined) {
    const { dom, state, load } = this.context;
    const { node, button } = dom;
    if (!state.cursor && !nextCursor) return;
    const controls = node("div", "pagination");
    if (state.cursor)
      controls.append(
        button("First page", () => {
          state.cursor = undefined;
          void load();
        }),
      );
    if (nextCursor)
      controls.append(
        button("Next page", () => {
          state.cursor = nextCursor;
          void load();
        }),
      );
    state.content.append(controls);
  }
  private playtestReview(signal: AbortSignal): PlaytestReview | undefined {
    const { api, state } = this.context;
    if (!state.canReviewPlaytests) return;
    return (kind, id, handled) =>
      api.json<{ handled: boolean }>(
        `/api/dev/${kind}/${encodeURIComponent(id)}/review`,
        signal,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ handled }),
        },
      );
  }
  private showRecording(
    data: RecordingDetail,
    signal: AbortSignal,
    media: PrivateMedia,
  ) {
    const { dom, api, deps, state, isCurrent, failure } = this.context;
    const { node, button } = dom;
    for (const audio of state.content.querySelectorAll("audio")) audio.pause();
    state.content.replaceChildren(
      recordingDetail(
        dom,
        data,
        media,
        this.openRecording,
        state.selectedOffset,
        this.playtestReview(signal),
      ),
    );
    state.selectedOffset = undefined;
    if (data.reportsNextCursor) {
      const nextArea = node("div", "pagination");
      const more = button("Load more reports in this session", () => {
        more.disabled = true;
        const query = new URLSearchParams({
          recordingId: data.recording.id,
          cursor: data.reportsNextCursor!,
          limit: "50",
        });
        void api
          .json<ReportsPage>(`/api/dev/reports?${query}`, signal)
          .then((page) => {
            if (!isCurrent(signal)) return;
            const reports = [
              ...new Map(
                [...data.reports, ...page.reports].map((report) => [
                  report.id,
                  report,
                ]),
              ).values(),
            ];
            this.showRecording(
              { ...data, reports, reportsNextCursor: page.nextCursor },
              signal,
              media,
            );
          })
          .catch((error) => {
            if (isCurrent(signal))
              failure(error, nextArea, () => {
                more.disabled = false;
                nextArea.replaceChildren(more);
              });
          });
      });
      nextArea.append(more);
      state.content.append(nextArea);
    }
    if (state.selectedReport) {
      const target = deps.document.getElementById(
        `report-${state.selectedReport}`,
      );
      if (target) {
        target.tabIndex = -1;
        target.focus();
        target.scrollIntoView?.({ block: "center" });
      } else
        state.content.prepend(
          node(
            "p",
            "notice",
            "The linked report is not on this page. Load more reports in this session to find it, or check All reports if it has expired.",
          ),
        );
    }
  }
  async loadRecording(id: string, signal: AbortSignal, media: PrivateMedia) {
    const { api, state, isCurrent } = this.context;
    const data = await api.json<RecordingDetail>(
      `/api/dev/recordings/${encodeURIComponent(id)}`,
      signal,
    );
    if (
      state.selectedReport &&
      !data.reports.some((report) => report.id === state.selectedReport)
    ) {
      try {
        const { report } = await api.json<{ report: ReportView }>(
          `/api/dev/reports/${encodeURIComponent(state.selectedReport)}`,
          signal,
        );
        if (report.recordingId === data.recording.id) data.reports.push(report);
      } catch (error) {
        if (!(error instanceof WorkspaceError && error.status === 404))
          throw error;
      }
    }
    if (isCurrent(signal)) this.showRecording(data, signal, media);
  }
  private pageQuery() {
    const { state } = this.context;
    const query = new URLSearchParams({ limit: "25" });
    if (state.cursor) query.set("cursor", state.cursor);
    return query;
  }
  async loadSessions(signal: AbortSignal) {
    const { dom, api, state, isCurrent } = this.context;
    const data = await api.json<RecordingsPage>(
      `/api/dev/recordings?${this.pageQuery()}`,
      signal,
    );
    if (!isCurrent(signal)) return;
    state.content.replaceChildren(
      recordingList(dom, data.recordings, this.openRecording),
    );
    this.pagination(data.nextCursor);
  }
  async loadReports(signal: AbortSignal, media: PrivateMedia) {
    const { dom, api, state, isCurrent } = this.context;
    const { node } = dom;
    const data = await api.json<ReportsPage>(
      `/api/dev/reports?${this.pageQuery()}`,
      signal,
    );
    if (!isCurrent(signal)) return;
    state.content.replaceChildren(
      node(
        "p",
        "muted",
        "All reports, including reports sent without a recording. Screenshots load privately when opened.",
      ),
    );
    if (!data.reports.length)
      state.content.append(
        node(
          "p",
          "empty-state",
          "No reports yet. Reports sent from any game will appear here.",
        ),
      );
    for (const report of data.reports)
      state.content.append(
        reportArticle(
          dom,
          report,
          media,
          this.openRecording,
          undefined,
          this.playtestReview(signal),
        ),
      );
    this.pagination(data.nextCursor);
  }
  async loadActions(signal: AbortSignal) {
    const { dom, api, deps, state, isCurrent, failure, openIssue } =
      this.context;
    const { node } = dom;
    const query = this.pageQuery();
    if (state.actionStatus) query.set("status", state.actionStatus);
    if (state.actionGame) query.set("gameId", state.actionGame);
    const data = await api.json<ActionsPage>(
      `/api/dev/actions?${query}`,
      signal,
    );
    if (!isCurrent(signal)) return;
    state.content.replaceChildren(
      node(
        "p",
        "muted",
        "Explicit spoken development directives become proposals. Proposals do not start work automatically. Evidence links open the original session and related reports.",
      ),
      tokenTools(dom, api, signal, state.tokens, failure),
      githubConnection(dom, api, signal, deps.account.connectGithub),
      renderActions(dom, data, this.openRecording, openIssue),
    );
    state.actionsPage = data;
    this.pagination(data.nextCursor);
  }
}
