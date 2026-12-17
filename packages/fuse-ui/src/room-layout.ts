import { settingsActionMarkup } from "./settings-actions.js";
import {
  createRoomShell,
  mountRoomShell,
  type RoomShell,
} from "./room-shell.js";
import { createSeats } from "./room-seats.js";
import { RoomAdmission } from "./room-admission.js";
export { createRoomAppearance } from "./room-admission.js";
import type { Roster, RosterFriends } from "./lobby.js";
import { mountAttract, type AttractFactory } from "./attract.js";

/** The requested seat is carried by the existing game-owned admission action. */
export function requestedRoomSlot(element: HTMLElement): number | undefined {
  const value = element.dataset.slot;
  return value === undefined ? undefined : Number(value);
}

/** The friends system in a room: a game's `social.friends`. */
export interface RoomFriends extends RosterFriends {
  /** Opens the friends panel, where a friend is invited into this room. */
  open(): void;
}

export interface RoomLayoutOptions {
  /** Inline per-round room/player choices lead on the right; seats stay on the left, including solo rooms. */
  layout?: "players" | "configuration";
  /** Authored inline per-round choices; distinct from the settings dialog and general personal preferences. */
  configuration?: readonly Node[];
  element: HTMLElement;
  invite?: HTMLElement;
  roster: Roster | HTMLElement;
  capacity: number;
  join?: HTMLFormElement;
  appearance?: readonly Node[];
  addAI?: HTMLButtonElement;
  settings?: readonly Node[];
  /** Use false when every choice is already visible in the room. */
  settingsTrigger?: HTMLButtonElement | false;
  onSettings?: () => void;
  actions?: readonly Node[];
  /** Main match action stays beside the invitation, before Room settings. */
  primaryAction?: HTMLElement;
  mainMenuAction?: HTMLElement;
  mainMenuHref?: string;
  title?: string;
  modes?: readonly Node[];
  background?: AttractFactory;
  slotColor?: (slot: number) => string;
  /** What a seat is, when that is more than its number (a role, a team). The seat's number is on its chip. */
  slotLabel?: (slot: number) => string;
  /**
   * The label says what an open seat is (a team, a role) and the row of whoever sits there already says it too: a
   * taken seat then shows the player alone, as a seat with no label does.
   */
  slotLabelOpenOnly?: boolean;
  playerName?: () => string | undefined;
  /**
   * Settings and the main action across the room's top, beside Back, where a dialog's bar has them: they stay on
   * screen however long the room's own choices run. Without it they close the invitation's column.
   */
  actionsInHeader?: boolean;
  /** A game's own actions in the header, before Settings (a song select's OPTIONS). Implies `actionsInHeader`. */
  headerActions?: readonly Node[];
  /**
   * A room on one device (a solo game): no invitation and actions in the header. Without configuration layout,
   * it uses one column with seats as a strip of who is here and the next open one.
   */
  compact?: boolean;
  /** Controls that replace the seat list in a compact configuration room. */
  soloControls?: HTMLElement;
  /**
   * Show every open seat when players choose a role or team. Defaults to true for named seats.
   */
  compactShowsEverySeat?: boolean;
  /** Beside Back, in the header. */
  heading?: string;
  /** The host's own choices for the room (a shared TV), under the invitation. */
  extras?: readonly Node[];
  /** The connection's state: one quiet line at the foot of the room. */
  status?: HTMLElement;
  /**
   * The seat this viewer holds, if it holds one. With `onMove`, every open seat then offers "Sit here": a seated
   * player moves to any free seat while the room waits, and a team or a colour follows the seat.
   */
  ownSlot?: () => number | undefined;
  /** Ask the room to move this viewer to an open seat (the game's own join command, naming the seat). */
  onMove?: (slot: number) => void;
  /**
   * A viewer whose name is known (an account, or one remembered in the join form) is seated on arriving, host and
   * guest alike: the room submits the game's own join form once, for whichever seat is free. `false` leaves the first
   * seat to a click, for a room where arriving is not playing.
   */
  autoSeat?: boolean;
  /**
   * The friends system, the same in every room: ADD FRIEND on the row of each player the service has matched to
   * an account (the roster must be a `createRoster` whose member ids are the room's), and INVITE FRIENDS under
   * Copy link on the invitation.
   */
  friends?: RoomFriends;
}

function trackRoomVisibility({ options, root }: RoomShell) {
  let stopBackground: (() => void) | undefined;
  let active = true;
  const syncBackground = () => {
    if (!options.background) return;
    if (root.hidden || !active) {
      stopBackground?.();
      stopBackground = undefined;
    } else if (!stopBackground && root.isConnected) {
      root
        .querySelectorAll(":scope > .fui-attract, :scope > .fui-attract-toggle")
        .forEach((node) => node.remove());
      stopBackground = mountAttract(root, options.background);
    }
  };
  function setBackgroundActive(value: boolean) {
    active = value;
    syncBackground();
  }
  return {
    syncBackground,
    setBackgroundActive,
    dispose(observer: MutationObserver | undefined) {
      active = false;
      observer?.disconnect();
      stopBackground?.();
    },
  };
}
function observeRoom(
  { options, doc, root, roster }: RoomShell,
  entry: RoomAdmission,
  refresh: () => void,
) {
  const { placeAdmission } = entry;
  const Observer = doc.defaultView?.MutationObserver;
  const observer = Observer
    ? new Observer(() => {
        placeAdmission();
        refresh();
      })
    : undefined;
  observer?.observe(root, { attributes: true, attributeFilter: ["hidden"] });
  observer?.observe(roster, { childList: true });
  const admission = entry.form;
  if (admission)
    observer?.observe(admission, {
      attributes: true,
      attributeFilter: ["hidden"],
    });
  if (options.addAI)
    observer?.observe(options.addAI, {
      attributes: true,
      attributeFilter: ["hidden", "disabled"],
    });
  return observer;
}
function watchRoster(
  options: RoomLayoutOptions,
  current: { occupiedSlots: Set<number> | undefined },
  update: (occupied: number) => void,
) {
  if ("observe" in options.roster) {
    const list = options.roster;
    list.observe((members) => {
      current.occupiedSlots = members.every(
        (member) => member.slot !== undefined,
      )
        ? new Set(members.map((member) => member.slot!))
        : undefined;
      for (const [id, row] of list.entries()) {
        row.classList.add("fui-roster-row");
        const member = members.find((member) => member.id === id);
        if (member)
          row.dataset.slot = String(member.slot ?? members.indexOf(member));
      }
      update(members.length);
    });
  }
}
/** A shared waiting room; adapters keep their existing commands, permissions and state updates. */
export function createRoomLayout(options: RoomLayoutOptions) {
  const shell = createRoomShell(options);
  const { root, configure, left, settings } = shell;
  const entry = new RoomAdmission(shell);
  const { admissionDialog, placeAdmission, updateAdmission, autoSeat } = entry;
  let occupiedCount = 0;

  // Callbacks during a seat update can change which slots are occupied.
  const occupancy: {
    capacity: number;
    occupiedSlots: Set<number> | undefined;
  } = { capacity: 0, occupiedSlots: undefined };
  const updateSeats = createSeats(shell, entry, occupancy);
  mountRoomShell(shell, entry);
  const background = trackRoomVisibility(shell);
  const { syncBackground, setBackgroundActive } = background;
  occupancy.capacity = options.capacity;
  const update = (
    occupied: number,
    nextCapacity = occupancy.capacity,
    seats?: readonly number[],
  ) => {
    if (seats) occupancy.occupiedSlots = new Set(seats);
    occupiedCount = occupied;
    occupancy.capacity = nextCapacity;
    // Room settings closes the invitation's column, under START and whatever a game put there since.
    if (
      !root.hidden &&
      configure.parentElement === left &&
      left.lastElementChild !== configure
    )
      left.append(configure);
    updateSeats(occupied);
    updateAdmission();
    if (root.hidden && settings.dialog.open) settings.dialog.close();
    syncBackground();
    autoSeat();
  };
  watchRoster(options, occupancy, update);
  update(0);
  entry.markBuilt();
  // Several games compose the room offscreen and attach it before the first
  // runtime frame. Claim the landing scene before its next animation frame.
  if (options.background && !root.isConnected) queueMicrotask(syncBackground);
  const observer = observeRoom(shell, entry, () => update(occupiedCount));
  return {
    element: root,
    update,
    settings: settings.dialog,
    setActive(active: boolean) {
      if (!active && settings.dialog.open) settings.dialog.close();
      if (!active && admissionDialog.dialog.open)
        admissionDialog.dialog.close();
      setBackgroundActive(active);
    },
    dispose() {
      background.dispose(observer);
    },
    attachJoin(form: HTMLFormElement) {
      entry.attach(form);
      observer?.observe(form, {
        attributes: true,
        attributeFilter: ["hidden"],
      });
      placeAdmission();
      update(occupiedCount);
    },
  };
}
type RoomMarkup = {
  /** Match the retained-DOM layout's explicit per-round configuration mode. */
  layout?: "players" | "configuration";
  configuration?: string;
  invite: string;
  players: string;
  join: string;
  settings: string;
  actions: string;
  primaryAction?: string;
  mainMenu?: string;
  occupied: number;
  capacity: number;
  occupiedSlots?: readonly number[];
  canJoin?: boolean;
  /** The viewer is seated and may move: every open seat offers "Sit here" (`data-action="move-slot"`). */
  canMove?: boolean;
  canAddAI?: boolean;
  slotColors?: readonly string[];
  slotPlayers?: readonly { slot: number; html: string }[];
  /** Settings and the primary action sit in the room's header, after Back and the heading, as in `createRoomLayout`. */
  actionsInHeader?: boolean;
  /** The header's title, e.g. "Room". Escaped by the caller like every other slot. */
  heading?: string;
  /** The connection's line at the room's foot. */
  status?: string;
};
function seatMarkup(options: RoomMarkup) {
  const open = Array.from(
    {
      length: Math.max(
        options.capacity,
        ...(options.occupiedSlots ?? []).map((slot) => slot + 1),
      ),
    },
    (_, index) =>
      (
        options.occupiedSlots
          ? options.occupiedSlots.includes(index)
          : index < options.occupied
      )
        ? `<div class="fui-room-open-slot fui-slot-plain fui-slot-occupied" data-slot="${index}" style="--slot-color:${options.slotColors?.[index] ?? "#b9d0e1"}"><span class="fui-slot-chip" aria-hidden="true">${index + 1}</span><span class="fui-slot-label">Seat ${index + 1}</span><ul class="fui-slot-occupant">${options.slotPlayers?.find((player) => player.slot === index)?.html ?? ""}</ul></div>`
        : index >= options.capacity
          ? ""
          : `<div class="fui-room-open-slot fui-slot-plain${options.canJoin || options.canMove || options.canAddAI ? "" : " fui-slot-idle"}" data-slot="${index}" style="--slot-color:${options.slotColors?.[index] ?? "#b9d0e1"}"><span class="fui-slot-chip" aria-hidden="true">${index + 1}</span><span class="fui-slot-label">Open seat</span><div class="fui-slot-controls">${options.canJoin ? `<button data-action="take-slot" data-slot="${index}">Join</button>` : options.canMove ? `<button data-action="move-slot" data-slot="${index}">Sit here</button>` : ""}${options.canAddAI ? `<button data-action="add-bot" data-slot="${index}">Add AI</button>` : ""}</div></div>`,
  ).join("");
  return open;
}
/** The same layout for apps that reconcile escaped HTML instead of retaining DOM nodes.
 * All HTML slots are authored and escaped by the calling game's existing markup renderer.
 */
export function roomLayoutMarkup(options: RoomMarkup): string {
  const open = seatMarkup(options);
  const inHeader = options.actionsInHeader === true;
  const primary = options.primaryAction
    ? `<div class="fui-room-primary-action">${options.primaryAction}</div>`
    : "";
  const configure = `<button class="fui-room-configure fui-settings-action" data-action="open-room-settings" aria-label="Room settings">${settingsActionMarkup("room")}</button>`;
  const seats = `<h2>Players <span class="fui-room-count">${options.occupied} / ${options.capacity}</span></h2>${options.players}<div class="fui-room-open-slots">${open}</div>`;
  const configuration = options.layout === "configuration";
  const choices = options.configuration
    ? `<div class="fui-room-configuration-content">${options.configuration}</div>`
    : "";
  return `<main class="fui-room-layout${inHeader ? " fui-room-actions-top" : ""}${configuration ? " fui-room-configuration" : ""}"><header class="fui-page-head fui-room-head">${options.mainMenu ?? '<a class="fui-back fui-room-main-menu" href="./" aria-label="Back">Back</a>'}${options.heading !== undefined || inHeader ? `<h2 class="fui-page-title">${options.heading ?? ""}</h2>` : ""}${inHeader ? `<div class="fui-page-actions">${configure}${primary}</div>` : ""}</header><aside class="fui-room-invitation">${options.invite}${inHeader ? "" : primary + configure}${configuration ? `<section class="fui-room-seats">${seats}</section>` : ""}</aside><section class="fui-room-players">${configuration ? "" : seats}${choices}<div class="fui-room-actions">${options.actions}</div></section>${options.status !== undefined ? `<div class="fui-room-status">${options.status}</div>` : ""}<dialog class="fui-dialog fui-menu-dialog fui-slot-admission" data-room-name aria-label="Join the game"><header class="fui-dialog-bar"><button class="fui-back" data-action="close-room-name" aria-label="Back">Back</button><strong class="fui-dialog-title">Join the game</strong></header><div class="fui-dialog-body">${options.join}</div></dialog><dialog class="fui-dialog fui-menu-dialog" data-room-settings aria-label="Room settings"><header class="fui-dialog-bar"><button class="fui-back" data-action="close-room-settings" aria-label="Back">Back</button><strong class="fui-dialog-title">Room settings</strong></header><div class="fui-dialog-body">${options.settings}</div></dialog></main>`;
}
