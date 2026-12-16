import type { WorkspaceContext } from "./workspace-state.js";
import {
  type EventConstraint,
  type EventFilters,
} from "fuse-telemetry/explorer-contracts";
import { constrain, filterEditor, gameAutocomplete } from "./filters.js";
import { actionStatuses } from "./actions.js";

export class WorkspaceToolbar {
  constructor(private readonly context: WorkspaceContext) {}

  private readonly undo = () => {
    const { state, shell, load } = this.context;
    const previous = state.filterHistory.pop();
    if (!previous) return;
    state.eventFilters = previous.eventFilters;
    state.columns = previous.columns;
    state.customColumns = previous.customColumns;
    Object.assign(state.filters, previous.filters);
    Object.assign(state.filterDraft, previous.filterDraft);
    state.current = previous.view;
    shell();
    void load();
  };
  readonly undoKey = (event: KeyboardEvent) => {
    const { state } = this.context;
    state.keyboardMode = true;
    const target = event.target as HTMLElement | null;
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      event.key.toLowerCase() === "z" &&
      !target?.closest('textarea,input:not([type="checkbox"])') &&
      state.filterHistory.length
    ) {
      event.preventDefault();
      this.undo();
    }
  };
  readonly pointerMode = () => {
    this.context.state.keyboardMode = false;
  };
  readonly changeFilters = (
    next: EventFilters,
    rebuild = true,
    focusKey = "filters-summary",
  ) => {
    const { state, load } = this.context;
    state.remember();
    state.eventFilters = next;
    if (rebuild) this.buildToolbar(state.keyboardMode ? focusKey : undefined);
    else this.refreshToolbar();
    void load();
  };
  readonly addFilter = (rule: EventConstraint) => {
    const { state } = this.context;
    this.changeFilters(constrain(state.eventFilters, rule));
  };
  readonly selectSession = (
    player: string,
    sessionId: string,
    accountId?: string,
  ) => {
    const { state, shell, load } = this.context;
    state.remember();
    state.current = "events";
    state.eventFilters = constrain(
      constrain(state.eventFilters, {
        field: accountId ? "accountId" : "userId",
        operator: "eq",
        value: accountId ?? player,
      }),
      { field: "sessionId", operator: "eq", value: sessionId },
    );
    shell();
    return load();
  };
  readonly focusControl = (key: string) => {
    const { root } = this.context;
    const target = root.querySelector<HTMLElement>(`[data-focus-key="${key}"]`);
    if (target && !target.closest("[hidden]"))
      target.focus({ preventScroll: true });
  };
  readonly refreshToolbar = () => {
    const { dom, state } = this.context;
    const { node } = dom;
    const undoControl =
      state.toolbar.querySelector<HTMLButtonElement>(".undo-control");
    if (undoControl) undoControl.hidden = !state.filterHistory.length;
    for (const select of state.toolbar.querySelectorAll<HTMLSelectElement>(
      "select[data-event-field]",
    ))
      for (const key of state.availableFields)
        if (![...select.options].some((option) => option.value === key)) {
          const option = node("option", "", key.replace(/^properties\./, ""));
          option.value = key;
          select.append(option);
        }
  };
  private eventForm(form: HTMLFormElement) {
    const { state, dom, load } = this.context;
    const { node, field } = dom;
    const from = node("input");
    from.type = "date";
    from.value = state.filterDraft.from;
    from.addEventListener("input", () => {
      state.filterDraft.from = from.value;
    });
    from.required = true;
    const to = node("input");
    to.type = "date";
    to.value = state.filterDraft.to;
    to.addEventListener("input", () => {
      state.filterDraft.to = to.value;
    });
    to.required = true;
    const gameControl = gameAutocomplete(
        dom,
        state.gameIds,
        state.filterDraft.gameId,
        (value) => {
          state.filterDraft.gameId = value;
        },
      ),
      game = gameControl.input;
    form.append(
      field("From · UTC", from),
      field("To · UTC", to),
      field("Game ID", gameControl.element),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (from.value > to.value) {
        to.setCustomValidity("Choose an end date on or after the start date.");
        to.reportValidity();
        return;
      }
      to.setCustomValidity("");
      state.remember();
      state.filters.from = from.value;
      state.filters.to = to.value;
      state.filters.gameId = game.value.trim();
      void load();
    });
    to.addEventListener("input", () => to.setCustomValidity(""));
    from.addEventListener("input", () => to.setCustomValidity(""));
  }
  private actionForm(form: HTMLFormElement) {
    const { state, dom, load } = this.context;
    const { field, select } = dom;
    const status = select(actionStatuses, state.actionDraft.status);
    status.addEventListener("change", () => {
      state.actionDraft.status = status.value;
    });
    const gameControl = gameAutocomplete(
        dom,
        state.gameIds,
        state.actionDraft.gameId,
        (value) => {
          state.actionDraft.gameId = value;
        },
      ),
      game = gameControl.input;
    form.append(field("Status", status), field("Game ID", gameControl.element));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      state.actionStatus = status.value;
      state.actionGame = game.value.trim();
      state.cursor = undefined;
      void load();
    });
  }
  private sessionForm(form: HTMLFormElement) {
    const { state, dom, load } = this.context;
    const { node, button } = dom;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void load();
    });
    if (state.selectedRecording)
      form.append(
        button(
          "Back to sessions",
          () => {
            state.selectedRecording = undefined;
            state.selectedReport = undefined;
            state.selectedOffset = undefined;
            this.buildToolbar();
            void load();
          },
          "text-button",
        ),
      );
    form.append(
      node(
        "h2",
        "view-title",
        state.selectedRecording
          ? "Playtest session"
          : state.current === "sessions"
            ? "Playtest sessions"
            : "All reports",
      ),
    );
  }
  private appendFilterEditor() {
    const { state, dom } = this.context;
    state.toolbar.append(
      filterEditor(
        dom,
        state.eventFilters,
        state.availableFields,
        this.changeFilters,
      ),
    );
    const control = dom.button("Undo changes", this.undo, "quiet undo-control");
    control.dataset.focusKey = "undo";
    control.hidden = !state.filterHistory.length;
    control.title = "Undo changes (Cmd/Ctrl+Z)";
    state.toolbar.append(control);
  }

  private appendSubmit(form: HTMLFormElement) {
    const { state, dom, load } = this.context;
    const { node, button } = dom;
    const apply = node(
      "button",
      "primary",
      ["metrics", "events", "players", "actions"].includes(state.current)
        ? "Apply filters"
        : "Refresh",
    );
    apply.type = "submit";
    form.append(apply);
    if (["metrics", "events", "players", "actions"].includes(state.current))
      form.append(
        button("Refresh", () => {
          void load();
        }),
      );
  }

  readonly buildToolbar = (focusKey?: string) => {
    const { state, dom } = this.context;
    const { node } = dom;
    state.toolbar.replaceChildren();
    const form = node("form", "filters");
    if (["metrics", "events", "players"].includes(state.current)) {
      this.eventForm(form);
    } else if (state.current === "actions") {
      this.actionForm(form);
    } else {
      this.sessionForm(form);
    }
    this.appendSubmit(form);
    state.toolbar.append(form);
    if (["metrics", "events", "players"].includes(state.current))
      this.appendFilterEditor();
    if (focusKey) this.focusControl(focusKey);
  };
}
