import { button, createBackLink, createPageHeader, el } from "fuse-ui";
import { slotColor } from "../render/palette.js";
import { type SessionModel } from "./presenter.js";
import { endpoints, withFlags, setText } from "./page-services.js";

export function connectionMessages() {
  const connecting = el("p", "Connecting to the room…", "fm-connecting"),
    closed = el("section", "", "fm-panel fm-closed"),
    closedRetry = button("TRY AGAIN", "fui-button fm-retry"),
    closedBack = el("a", "MAIN MENU", "fui-button-primary fm-closed-back"),
    closedHead = createPageHeader({
      back: createBackLink({ href: withFlags(endpoints.appUrl()) }),
    });
  closedBack.href = withFlags(endpoints.appUrl());
  closedRetry.onclick = () => location.reload();
  const closedActions = el("div", "", "fm-actions");
  closedActions.append(closedRetry, closedBack);
  closed.append(
    closedHead.element,
    el("h2", "ROOM CLOSED", "fui-lobby-title"),
    el(
      "p",
      "This room has ended, or it never existed. Try again, start a new one, or play solo.",
    ),
    closedActions,
  );
  closed.hidden = true;
  return { connecting, closed };
}
/** A session's standings under their heading: in the lobby between two songs, and on the result. */
export function sessionBlock() {
  const element = el("section", "", "fm-session"),
    title = el("h3"),
    list = el("ol");
  element.append(title, list);
  element.hidden = true;
  return {
    element,
    update(model: SessionModel | null) {
      element.hidden = !model;
      if (!model) return;
      setText(title, model.title);
      const rows = JSON.stringify(model.rows);
      if (list.dataset.rows === rows) return;
      list.dataset.rows = rows;
      list.replaceChildren(
        ...model.rows.map((row) => {
          const node = el("li", "", row.you ? "you" : "");
          if (row.slot >= 0) node.style.setProperty("--c", slotColor(row.slot));
          node.append(
            el("span", String(row.place)),
            el("b", row.you ? `${row.name} (you)` : row.name),
            el("small", row.wins),
            el("em", row.points),
          );
          return node;
        }),
      );
    },
  };
}
