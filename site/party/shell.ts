import { createAppPortal, createTopBar, el, button } from "fuse-ui";
import { createBrowserAnalytics } from "fuse-ui/analytics";
import { isEmbeddedPage } from "fuse-ui/embedded";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "./party.css";
import "./entry.css";
import "./lobby.css";
import "./results.css";

export function createPartyShell(
  app: HTMLElement,
  { search, base }: { search: string; base: string },
) {
  const analytics = createBrowserAnalytics("fuseos");
  analytics.start({ role: "party" });
  analytics.track("App Opened", { embedded: isEmbeddedPage(window) });
  document.body.classList.add("party-page");
  const header = el("header");
  header.append(
    createAppPortal({ document, current: "", search, base }).element,
  );
  createTopBar({ element: header, gameId: "fuseos", music: false });
  const main = el("main", "", "party-page-main");
  const notice = el("aside", "", "party-notice");
  notice.setAttribute("role", "alert");
  notice.hidden = true;
  app.replaceChildren(header, main, notice);

  function showNotice(message: string, retry?: () => void) {
    notice.hidden = !message;
    const action = button(retry ? "Retry" : "Dismiss");
    action.onclick = () => {
      notice.hidden = true;
      retry?.();
    };
    notice.replaceChildren(el("span", message), action);
  }
  return { header, main, showNotice };
}
