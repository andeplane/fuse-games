import ReactDOM from "react-dom/client";

import {
  createBrowserOsAnalytics,
  OsAnalyticsContext,
} from "./analytics/osAnalytics";
import { App } from "./App";
import { FuseGamesContext } from "./fusegames/registry";
import { DialUpSessionContext } from "./sounds/dialup/dialUpSession";
import { FuseOsPrefsStoreContext } from "./settings/fuseosPrefsStore";
import { System32DepsContext } from "./system32/system32Deps";
import { createBrowserY2kDeps, Y2kDepsContext } from "./y2k/y2kDeps";
import { browserMircDeps, MircDepsContext } from "./mirc/mircDeps";
import { browserStartup } from "./browserStartup";
import { createBrowserPrograms } from "./BrowserPrograms";
import "./styles.css";

const {
  search,
  muted,
  games,
  prefsStore,
  redirect,
  initialOpen,
  system32Deps,
  dialUpSession,
  store,
} = browserStartup();
const BrowserPrograms = createBrowserPrograms(muted);
// The millennium bug strikes at local midnight; `?y2k=now` plays it on boot for a demo.
const y2kDeps = createBrowserY2kDeps({ search });

export function mountFuseOs(container: HTMLElement): void {
  // Reports the desktop's opening now, and every game launch from here on; the deep link's windows count too.
  const analytics = createBrowserOsAnalytics();
  for (const content of initialOpen)
    if (content.kind === "fusegame")
      analytics.gameLaunched(content.gameId, "window");
  // No React.StrictMode: its double mount in development restarts every embedded game twice.
  ReactDOM.createRoot(container).render(
    <FuseGamesContext.Provider value={games}>
      <FuseOsPrefsStoreContext.Provider value={prefsStore}>
        <OsAnalyticsContext.Provider value={analytics}>
          <BrowserPrograms>
            <System32DepsContext.Provider value={system32Deps}>
              <Y2kDepsContext.Provider value={y2kDeps}>
                <MircDepsContext.Provider value={browserMircDeps()}>
                  <DialUpSessionContext.Provider value={dialUpSession}>
                    <App store={store} initialOpen={initialOpen} />
                  </DialUpSessionContext.Provider>
                </MircDepsContext.Provider>
              </Y2kDepsContext.Provider>
            </System32DepsContext.Provider>
          </BrowserPrograms>
        </OsAnalyticsContext.Provider>
      </FuseOsPrefsStoreContext.Provider>
    </FuseGamesContext.Provider>,
  );
}

const root = document.getElementById("app");
if (redirect) window.location.replace(redirect);
else if (root) mountFuseOs(root);
