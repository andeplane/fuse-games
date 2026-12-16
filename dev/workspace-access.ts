import { WorkspaceError } from "./api.js";
import type { WorkspaceContext } from "./workspace-state.js";
import type { createAssistant } from "./assistant.js";

export class WorkspaceAccess {
  private loginReady = false;
  accountName = "";
  constructor(
    private readonly context: WorkspaceContext,
    private readonly identity: HTMLElement,
    private readonly assistant: ReturnType<typeof createAssistant>,
    private readonly cancel: () => AbortSignal,
  ) {}

  readonly failure = (
    error: unknown,
    target: HTMLElement,
    retry: () => void,
    current: () => boolean = () => true,
  ) => {
    const { dom, deps } = this.context;
    const { node, button } = dom;
    const message =
      error instanceof WorkspaceError
        ? error.message
        : "Could not connect to the developer service. Check your connection and retry.";
    const notice = node("div", "notice error");
    notice.setAttribute("role", "alert");
    notice.append(node("p", "", message), button("Retry", retry));
    if (
      error instanceof WorkspaceError &&
      error.status === 401 &&
      deps.account.reauthenticate
    ) {
      notice.append(
        button("Confirm Google sign-in", () => {
          void deps.account.reauthenticate!()
            .then(retry)
            .catch((reason: unknown) => {
              if (!current()) return;
              const message =
                deps.account.failure(reason) || "Sign-in cancelled.";
              this.failure(
                new WorkspaceError(401, message),
                target,
                retry,
                current,
              );
            });
        }),
      );
    }
    if (
      error instanceof WorkspaceError &&
      (error.status === 401 || error.status === 403)
    ) {
      notice.append(
        button("Use another Google account", () => {
          void deps.account
            .signOut()
            .catch(() =>
              this.signedOut("Could not sign out. Retry from this browser."),
            );
        }),
      );
    }
    target.replaceChildren(notice);
  };
  private signedOut(message = "") {
    const { dom, deps, state, main } = this.context;
    const { node, button } = dom;
    const { cancel, assistant, identity, loginReady } = this;
    cancel();
    assistant.clear();
    state.actionsPage = undefined;
    state.eventFilters = { groups: [] };
    state.filterHistory.length = 0;
    state.tokens.length = 0;
    identity.replaceChildren();
    const panel = node("section", "auth-panel");
    panel.append(
      node("h2", "", "Sign in to continue"),
      node(
        "p",
        "",
        "Metrics, playtest recordings and reports are private. Sign in with an approved developer Google account.",
      ),
    );
    const signIn = button(
      loginReady ? "Sign in with Google" : "Preparing Google sign-in…",
      () => {
        signIn.disabled = true;
        void deps.account.signIn().catch((error) => {
          const reason = deps.account.failure(error);
          this.signedOut(reason);
        });
      },
      "primary",
    );
    signIn.disabled = !loginReady;
    panel.append(signIn);
    if (message) {
      const notice = node("p", "error", message);
      notice.setAttribute("role", "alert");
      panel.append(notice);
    }
    panel.append(
      node(
        "p",
        "muted",
        "Access is verified by the server. Signing in alone does not grant developer access.",
      ),
    );
    main.replaceChildren(panel);
  }
  private async authorize(name: string) {
    const { dom, api, state, main, shell, load, isCurrent } = this.context;
    const { node } = dom;
    const { cancel, failure } = this;
    const signal = cancel();
    main.replaceChildren(
      node("p", "loading-state", "Verifying developer access…"),
    );
    try {
      const me = await api.json<{ capabilities?: string[] }>(
        "/api/dev/me",
        signal,
      );
      const catalog = await api.json<{ gameIds: string[] }>(
        "/api/dev/catalog",
        signal,
      );
      if (Array.isArray(catalog.gameIds)) state.gameIds = catalog.gameIds;
      if (!isCurrent(signal)) return;
      this.accountName = name;
      state.canReviewPlaytests = me.capabilities?.includes("token") ?? false;
      shell();
      await load();
    } catch (error) {
      if (isCurrent(signal))
        failure(error, main, () => {
          void this.authorize(name);
        });
    }
  }
  watch(disposed: () => boolean) {
    const { deps, main } = this.context;
    const unwatch = deps.account.watch((account) => {
      if (disposed()) return;
      if (account) void this.authorize(account.name);
      else this.signedOut();
    });
    void deps.account
      .ready()
      .then(() => {
        this.loginReady = true;
        const login =
          main.querySelector<HTMLButtonElement>(".auth-panel button");
        if (login) {
          login.disabled = false;
          login.textContent = "Sign in with Google";
        }
      })
      .catch(() => {
        if (!disposed())
          this.signedOut(
            "Google sign-in could not load. Reload this page to retry.",
          );
      });
    return unwatch;
  }
}
