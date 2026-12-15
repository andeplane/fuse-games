import { validRoomCode } from "fuse-network-protocol";
import { MAX_PLAYER_NAME, seatPlayerName } from "fuse-platform/player-name";
import {
  backOnEscape,
  button,
  createBackButton,
  createNameEntry,
  createPageHeader,
  createQrScanButton,
  elementsFor,
} from "fuse-ui";

interface PartyEntryOptions {
  host: boolean;
  code: string;
  display: boolean;
  name: string;
  back(): void;
  submit(name: string, code: string): void;
}

export function createPartyEntry(root: HTMLElement, opts: PartyEntryOptions) {
  const document = root.ownerDocument;
  const el = elementsFor(document);
  const host = opts.host && !opts.display;
  const title = opts.display ? "Shared TV" : host ? "Host Party" : "Join Party";
  const action = opts.display ? "Connect" : host ? "Create" : "Join";
  let pending = false;
  let disposed = false;
  const code = el("input");
  const error = el("p", "", "fui-name-hint");
  error.setAttribute("role", "alert");
  error.hidden = true;
  const invalid = (message: string) => {
    error.hidden = false;
    error.textContent = message;
    code.setAttribute("aria-invalid", "true");
    code.focus();
  };
  const accept = (name: string) => {
    if (disposed || pending) return;
    const value = host ? "" : code.value.trim().toUpperCase();
    if (!host && !validRoomCode(value)) {
      invalid("Enter the six letters or numbers from the party code.");
      return;
    }
    code.value = value;
    opts.submit(name, value);
  };
  const player = opts.display
    ? undefined
    : createNameEntry({
        document,
        initial: opts.name,
        normalize: (raw) => seatPlayerName(raw) ?? "",
        maxLength: MAX_PLAYER_NAME * 2,
        buttonText: action,
        missingText: "Enter a player name.",
        onSubmit: accept,
      });
  const form = player?.form ?? el("form");
  const submit = player?.submit ?? button(action, "", document);
  submit.type = "submit";
  submit.dataset.partySubmit = "";
  submit.classList.add("fui-button-primary");
  if (!player)
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      accept("");
    });
  const back = createBackButton({ document, onBack: opts.back });
  const header = createPageHeader({ document, back, actions: [submit] });
  const body = el("section", "", "party-entry-panel");
  const explanation = opts.display
    ? "Show the game on this screen. Players use their phones as controllers."
    : host
      ? "Choose the games and invite friends to compete for the Cup."
      : "Use the code from your host to take a seat for the whole Cup.";
  body.append(el("h1", title), el("p", explanation));
  const fields = el("div", "", "party-entry-fields");
  function addField(text: string, input: HTMLInputElement, hint: HTMLElement) {
    const field = el("div");
    const label = el("label", text);
    label.append(input);
    field.append(label, hint);
    fields.append(field);
  }
  if (player) {
    player.input.dataset.partyName = "";
    addField("Your name", player.input, player.hint);
  }
  let scan: HTMLButtonElement | undefined;
  if (!host) {
    code.dataset.partyCode = "";
    code.placeholder = "ABC123";
    code.value = opts.code.trim().toUpperCase();
    code.autocapitalize = "characters";
    code.autocomplete = "off";
    code.maxLength = 12;
    code.spellcheck = false;
    code.setAttribute("aria-required", "true");
    code.addEventListener("input", () => {
      error.hidden = true;
      code.removeAttribute("aria-invalid");
    });
    addField("Party code", code, error);
    if (!opts.display)
      scan = createQrScanButton({
        document,
        valid: validRoomCode,
        className: "fui-button",
        onRoom(room) {
          if (disposed || pending) return;
          code.value = room.code;
          error.hidden = true;
          code.removeAttribute("aria-invalid");
          if (player) player.input.focus();
        },
        onOtherGame: () => invalid("Scan the QR code from the party lobby."),
      });
  }
  body.append(fields);
  if (scan) body.append(scan);
  const progress = el("p", "", "party-entry-progress");
  progress.setAttribute("role", "status");
  body.append(progress);
  form.classList.add("fui-page", "party-entry");
  form.replaceChildren(header.element, body);
  root.replaceChildren(form);
  const release = backOnEscape(back, { document });
  if (player && (host || !seatPlayerName(player.input.value)))
    player.input.focus();
  else if (!validRoomCode(code.value)) code.focus();
  else submit.focus();

  return {
    busy(busy: boolean) {
      pending = busy;
      progress.textContent = busy ? "Connecting…" : "";
      form.setAttribute("aria-busy", String(busy));
      submit.disabled = busy;
      code.disabled = busy;
      if (scan) scan.disabled = busy;
      if (player) player.input.disabled = busy;
    },
    destroy() {
      disposed = true;
      release();
      form.remove();
    },
  };
}
