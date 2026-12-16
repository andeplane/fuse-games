import { el } from "./dom.js";
import { createDialog } from "./dialog.js";
import type { RoomShell } from "./room-shell.js";
export function createRoomAppearance(content: readonly Node[], doc: Document) {
  const details = el("details", "", "join-appearance", doc);
  details.append(el("summary", "Appearance", "", doc), ...content);
  return details;
}

export class RoomAdmission {
  readonly parking: HTMLElement;
  readonly admissionDialog: ReturnType<typeof createDialog>;
  private joinHome: Comment | undefined;
  form: HTMLFormElement | undefined;
  private built = false;
  private autoSeated: boolean;
  constructor(private readonly shell: RoomShell) {
    const { options, doc, joinActions } = shell;
    this.form = options.join;
    if (this.form && options.appearance?.length)
      this.form.append(createRoomAppearance(options.appearance, doc));
    if (this.form?.parentNode) {
      this.joinHome = doc.createComment(
        "Late join form returns here during play",
      );
      this.form.before(this.joinHome);
    }
    if (options.addAI) {
      options.addAI.textContent = "Add AI";
      joinActions.append(options.addAI);
    }
    this.admissionDialog = createDialog({
      title: "Join the game",
      document: doc,
    });
    this.admissionDialog.dialog.classList.add(
      "fui-menu-dialog",
      "fui-slot-admission",
    );
    this.parking = el("div", "", "fui-slot-parking", doc);
    this.parking.hidden = true;
    this.autoSeated = options.autoSeat === false;
    this.typedIsTheirs(this.form);
  }
  readonly joinSlot = (index: number) => {
    if (!this.form) return;
    this.form.dataset.slot = String(index);
    const input = this.form.querySelector<HTMLInputElement>(
      'input:not([type="checkbox"]):not([type="radio"])',
    );
    const accountName = this.shell.options.playerName?.();
    if (input && accountName) input.value = accountName;
    if (input?.value.trim()) {
      this.form.requestSubmit();
      if (input.getAttribute("aria-invalid") === "true")
        this.admissionDialog.show({ title: `Join seat ${index + 1}` });
    } else {
      this.admissionDialog.show({ title: `Join seat ${index + 1}` });
      input?.focus();
    }
  };
  /** Seated already, in a game that lets a seat be changed: an open seat is somewhere to move, not to join. */
  // Not asked while the layout is being built: a game's `ownSlot` reads state it declares after its room.
  readonly moving = () =>
    this.built &&
    this.shell.options.onMove !== undefined &&
    this.shell.options.ownSlot?.() !== undefined;
  // A name being typed is the player's to submit. Without this the room would seat a newcomer on its next update,
  // under the first letter typed.
  private readonly typedIsTheirs = (form: HTMLElement | undefined) =>
    form?.addEventListener("input", () => {
      this.autoSeated = true;
    });
  /**
   * Opening or entering a room is taking a seat in it. Once, when the join form is first on offer to a viewer with a
   * name: no seat is named, so the room gives the first free one, and "Sit here" moves the player from there.
   */
  readonly autoSeat = () => {
    if (
      this.autoSeated ||
      !this.built ||
      this.shell.root.hidden ||
      !this.form ||
      this.form.hidden
    )
      return;
    if (typeof this.form.requestSubmit !== "function") return;
    const input = this.form.querySelector<HTMLInputElement>(
      'input:not([type="checkbox"]):not([type="radio"])',
    );
    const name = this.shell.options.playerName?.() || input?.value.trim();
    if (
      !name ||
      this.form.querySelector<HTMLButtonElement>('button[type="submit"]')
        ?.disabled
    )
      return;
    this.autoSeated = true;
    if (input) input.value = name;
    delete this.form.dataset.slot;
    this.form.requestSubmit();
  };
  readonly placeAdmission = () => {
    if (!this.form) return;
    if (
      !this.shell.root.hidden &&
      this.form.parentElement !== this.admissionDialog.body
    )
      this.admissionDialog.body.append(this.form);
    else if (
      this.shell.root.hidden &&
      this.form.parentElement === this.admissionDialog.body
    ) {
      if (this.joinHome?.isConnected) this.joinHome.after(this.form);
      else this.shell.root.after(this.form);
    }
    if (
      (this.shell.root.hidden || this.form.hidden) &&
      this.admissionDialog.dialog.open
    )
      this.admissionDialog.dialog.close();
  };
  readonly updateAdmission = () => {
    if (this.form) {
      const join = this.form;
      this.placeAdmission();
      const submit = join.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );
      if (submit && submit.textContent !== "Join") submit.textContent = "Join";
    }
  };
  markBuilt() {
    this.built = true;
  }
  attach(form: HTMLFormElement) {
    this.form = form;
    this.typedIsTheirs(form);
    this.joinHome = this.shell.doc.createComment("Late join form");
    form.before(this.joinHome);
  }
}
