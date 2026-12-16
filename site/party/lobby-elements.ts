import { button, createRoster, elementsFor, createDialog } from "fuse-ui";

export function createLobbyElements(root: HTMLElement) {
  const doc = root.ownerDocument,
    el = elementsFor(doc);
  const shell = el("section", "", "party-lobby");
  const roster = createRoster({ document: doc });
  const dialog = createDialog({ title: "Cup settings", document: doc });
  dialog.dialog.classList.add("fui-menu-dialog", "party-editor");
  const primary = button("Start Cup", "fui-button-primary", doc);
  const heading = el("div", "", "party-lineup-heading");
  const title = el("h2");
  const order = el("p", "", "party-order");
  const board = el("div", "", "party-grid");
  const status = el("p", "", "party-status");
  status.setAttribute("role", "status");
  const control = (label: string, run: () => void, cls = "") => {
    const item = button(label, cls, doc);
    item.onclick = run;
    return item;
  };

  function open(
    title: string,
    content: HTMLElement[],
    action?: HTMLButtonElement,
    gameId?: string,
  ) {
    dialog.dialog.dataset.editing = gameId ?? "";
    dialog.actions.replaceChildren(...(action ? [action] : []));
    dialog.show({ title, content });
  }
  function field(text: string, input: HTMLElement) {
    const label = el("label", "", "party-field");
    label.append(el("span", text), input);
    return label;
  }
  function selector(
    options: readonly { id: string; label: string }[],
    current: string,
  ) {
    const select = el("select");
    for (const { id, label } of options) {
      const option = el("option", label);
      option.value = id;
      select.append(option);
      if (id === current) option.selected = true;
    }
    return select;
  }

  return {
    doc,
    el,
    shell,
    roster,
    dialog,
    primary,
    heading,
    title,
    order,
    board,
    status,
    control,
    open,
    field,
    selector,
  };
}
