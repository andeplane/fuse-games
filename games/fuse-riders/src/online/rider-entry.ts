import type { RiderApp } from "./rider-app.js";
import { appUrl } from "./endpoints.js";
import { GAME_ID } from "../shared/game-id.js";
import { setupJoinForm } from "./rider-identity.js";
import { node } from "./dom.js";
import { connectHint } from "./connect-hint.js";
import { createJoinCard } from "./join-form.js";
import { createAppPortal } from "fuse-ui";
import { track } from "./analytics.js";
import { connectStatus } from "./analytics-text.js";

const BOOT_TIMEOUT_MS = 20000;
const ONE_SECOND_MS = 1000;
export class RiderEntry {
  private readonly riderApp: RiderApp;

  readonly header;
  readonly title;
  readonly status;
  readonly results;
  readonly menu;
  // Players read three link states (connected / connecting / trouble); the runtime's full wording stays in the tooltip and the ROOM diagnostics.
  readonly statusAction;
  readonly roundChip;
  rawStatus;
  replacedHost;
  readonly joinForm;

  private readonly bootNote;
  readonly booting;
  // Every role now waits on the boot card, so the connect hint belongs to it rather than to the join card: an invited
  // phone whose host is on another network must still be told that, and told it where it is looking.
  private readonly joinNote;
  readonly joinPanel;
  // A seat that vanishes on its own is a bug; a seat the host took back is a decision, so the join card says which it was.
  readonly kickedNote;
  // The removal message reaches this page a little before the entry that frees the seat does, so the note cannot be
  // cleared by "still seated": it stands until this device is back in the room.
  kickedFromRoom;
  wasInRoom;
  /**
   * This page has seen the room list this device at least once. It latches: once the room has held us, an absence
   * is a removal rather than an arrival, and only an arrival seats itself. Separate from `wasInRoom`, which is the
   * previous frame's membership and is rewritten every frame.
   */
  everInRoom;
  /** When this device first asked for a seat, so an arrival that is never seated stops waiting silently. */
  seatingSince;
  /** The account name has been offered to the room once; a refusal is its answer and is not asked again. */
  accountNameSent;
  /**
   * How long an arrival holds the boot card while its seat is granted. A seat normally lands in one round trip; past
   * this the room is refusing it (full, or a manager that never answered) and the join card comes up instead, where
   * the reason is shown and JOIN AS SPECTATOR is offered. Without it a full room would leave a phone reading
   * PREPARING ROOM with no way to watch.
   */

  // A stalled arrival shows its actual transport reason and diagnostics guidance.
  private readonly bootAt;
  private connectFailed;
  booted;
  private readonly bootPoll;
  readonly overCard;
  readonly overNote;
  private readonly overHome;

  constructor(riderApp: RiderApp) {
    this.riderApp = riderApp;
    this.header = node("header", "", "online-header");
    this.title = node("strong", "", "room-brand");
    this.status = node("span", "Connecting…", "online-status");
    this.results = node("button", "RESULTS");
    this.menu = node("button", riderApp.page.solo ? "EXIT" : "ROOM");
    this.statusAction = node("button", "RETRY", "online-status-action");

    this.statusAction.hidden = true;

    this.statusAction.onclick = () => location.reload();
    this.roundChip = node("span", "", "online-round");

    this.roundChip.hidden = true;
    this.rawStatus = "";
    this.replacedHost = false;

    this.title.append(node("span", "FUSE"), node("span", "RIDERS"));

    this.title.setAttribute(
      "aria-label",
      riderApp.page.party
        ? "Fuse Riders"
        : `Fuse Riders · ${riderApp.page.code}`,
    );

    this.attachPortal(riderApp);
    this.results.hidden = true;

    this.results.title = "Reopen the match results";

    this.header.append(
      this.title,
      this.status,
      this.statusAction,
      this.roundChip,
      this.results,
    );
    this.joinForm = setupJoinForm(riderApp);
    this.bootNote = node("p", "Warming up the arena…", "room-boot-note");
    this.booting = node("div", "", "room-boot");

    this.booting.setAttribute("role", "status");

    this.booting.append(node("p", "PREPARING ROOM", "room-boot-title"));

    if (!riderApp.page.party)
      this.booting.append(
        node("strong", riderApp.page.code, "shared-room-code"),
      );
    this.joinNote = node("p", "", "room-join-note");

    this.joinNote.hidden = true;
    this.joinPanel =
      riderApp.page.role === "joiner"
        ? createJoinCard(
            riderApp.page.code,
            this.joinForm.element,
            this.joinNote,
          )
        : this.joinForm.element;

    if (riderApp.page.role !== "joiner")
      this.joinForm.element.prepend(
        node("p", "JOIN THE RACE", "lobby-join-title"),
      );
    this.kickedNote = node(
      "p",
      "The host removed you from the room. You can join again.",
      "join-kicked",
    );

    this.kickedNote.hidden = true;

    this.kickedNote.setAttribute("role", "status");

    this.joinForm.element.prepend(this.kickedNote);
    this.kickedFromRoom = false;
    this.wasInRoom = false;
    this.everInRoom = false;
    this.seatingSince = 0;
    this.accountNameSent = false;

    this.booting.append(this.bootNote);
    this.bootAt = performance.now();
    this.connectFailed = false;
    this.booted = false;
    this.bootPoll = setInterval(this.bootTick, ONE_SECOND_MS);
    this.overCard = node("div", "", "room-boot room-over-card");
    this.overNote = node(
      "p",
      "Room ended — return to menu to start again",
      "room-boot-note",
    );
    this.overHome = node("a", "BACK TO MENU", "room-over-home");

    this.overCard.setAttribute("role", "status");

    this.overHome.href = appUrl();

    this.overCard.append(
      node("p", "ROOM CLOSED", "room-boot-title"),
      node("strong", riderApp.page.code, "shared-room-code"),
      this.overNote,
      this.overHome,
    );
    // Every role opens on the boot card now: an invited device takes its own seat as soon as the room arrives, and the
    // join card is what it falls back to when the room will not seat it (kicked, or full).
    riderApp.page.app.replaceChildren(
      this.header,
      this.booting,
      this.joinPanel,
    );

    this.joinPanel.hidden = true;
  }
  // The brand is the way home on every screen. A closed room goes straight to the menu; anything live opens the same exit confirmation as EXIT / ROOM.
  readonly goHome = () => {
    if (this.riderApp.session.roomEnded) location.href = appUrl();
    else this.menu.click();
  };
  // Record the stalled connection at 20 seconds without guessing its network topology.
  readonly bootTick = () => {
    const waited = performance.now() - this.bootAt;
    this.bootNote.textContent = connectHint(this.rawStatus, waited);
    if (waited >= BOOT_TIMEOUT_MS && !this.connectFailed) {
      this.connectFailed = true;
      track("Connect Failed", {
        status: connectStatus(this.rawStatus),
        secondsWaiting: Math.round(waited / ONE_SECOND_MS),
      });
    }
  };
  // The first frame (or the room ending) takes the boot card down; the screen derived next drops `.booting`.
  readonly bootDone = () => {
    if (this.booted) return;
    this.booted = true;
    clearInterval(this.bootPoll);
    this.booting.remove();
    this.bootNote.remove();
  };

  private attachPortal(riderApp: RiderApp) {
    if (riderApp.page.party) return;
    this.title.setAttribute("role", "link");
    this.title.tabIndex = 0;
    this.title.title = "Back to the main menu";
    this.title.onclick = this.goHome;
    this.title.onkeydown = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.goHome();
      }
    };
    this.header.append(
      createAppPortal({
        document,
        current: GAME_ID,
        base: import.meta.env.BASE_URL,
        search: location.search,
      }).element,
    );
  }
}
