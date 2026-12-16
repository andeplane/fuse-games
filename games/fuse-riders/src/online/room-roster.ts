import { createRoster } from "fuse-ui";
import type { RoomCommand } from "./room-runtime.js";
import type {
  StandingView,
  RoomView,
  RemoveView,
  SwitchView,
} from "./room-presenter.js";
import type { RoomScreen } from "./room-screen.js";
import type { WorldView } from "../engine/view.js";
import type { AvatarId } from "../engine/avatar-id.js";
import { createAvatarPortrait } from "../client/avatar-heads.js";
import { node, setAttributeIfChanged, setIfChanged } from "./dom.js";

type ScoreCard = {
  entry: HTMLElement;
  label: HTMLElement;
  head: HTMLElement;
  avatar: AvatarId;
  remove: HTMLButtonElement;
  /** This row's remove button asks twice: it belongs to a person, not an AI rider. */
  confirms: boolean;
  /** The name and points last written. */
  shown: string;
};
type RosterActions = {
  command: (cmd: RoomCommand) => void;
  local: (id: string) => boolean;
};
const showSwitch = (button: HTMLButtonElement, view: SwitchView) => {
  setIfChanged(button, "hidden", view.hidden);
  setIfChanged(button, "disabled", view.disabled);
  setIfChanged(button, "textContent", view.label);
  setAttributeIfChanged(button, "aria-label", view.title);
  setIfChanged(button, "title", view.title);
};
function createRemoveButtons() {
  /**
   * Removing a friend is one tap away from removing an AI rider, and much worse to get wrong, so a human row asks
   * twice: the first tap turns the button into KICK? for two seconds and only the second one sends the command.
   */
  const KICK_CONFIRM_MS = 2000;
  const arming = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>();
  const disarm = (button: HTMLButtonElement) => {
    const timer = arming.get(button);
    if (timer === undefined) return;
    clearTimeout(timer);
    arming.delete(button);
    button.textContent = "×";
    button.classList.remove("arming");
  };
  const removeTapped = (
    button: HTMLButtonElement,
    { confirms }: { confirms: boolean },
    act: () => void,
  ) => {
    if (!confirms || arming.has(button)) {
      disarm(button);
      act();
      return;
    }
    button.textContent = "KICK?";
    button.classList.add("arming");
    arming.set(
      button,
      setTimeout(() => disarm(button), KICK_CONFIRM_MS),
    );
  };
  /** One update for every remove button: the AI rider's, the friend's and the watcher's. */
  const showRemove = (button: HTMLButtonElement, view: RemoveView) => {
    setIfChanged(button, "hidden", view.hidden);
    setIfChanged(button, "disabled", view.disabled);
    setAttributeIfChanged(button, "aria-label", view.label);
    setIfChanged(button, "title", view.title);
    // A button that just went away or went dead must not stay armed: the next tap would kick without asking.
    if (view.hidden || view.disabled) disarm(button);
  };
  return { removeTapped, showRemove };
}
function createWatcherRoster(
  command: RosterActions["command"],
  { removeTapped, showRemove }: ReturnType<typeof createRemoveButtons>,
) {
  // The watching list: the rider row's height in neutral grey, no colour, no avatar and no READY, so the eight seats stay
  // the thing being read. It lives inside the rider column (the lobby grid has one cell per column) and CSS `order` keeps it last.
  const watchers = createRoster({
    title: "WATCHING",
    avatar: () => {
      const glyph = node("span", "👁", "watcher-glyph");
      glyph.setAttribute("aria-hidden", "true");
      return glyph;
    },
    classes: {
      root: "room-watchers",
      title: "room-watchers-title",
      row: "room-rider room-watcher",
      info: "",
      name: "",
      status: "",
      host: "host-badge",
    },
  });
  const lobbyWatchers = watchers.element;
  lobbyWatchers.hidden = true;
  lobbyWatchers.setAttribute("aria-label", "Watching");
  /** The manager's × on each watcher row: the roster owns the row, the game owns the button on it. */
  const watcherRemoves = new Map<string, HTMLButtonElement>();
  function createKickButton(watcherId: string) {
    const button = node("button", "×", "room-remove");
    button.onclick = () =>
      removeTapped(button, { confirms: true }, () =>
        command({ type: "kick", id: watcherId }),
      );
    watcherRemoves.set(watcherId, button);
    return button;
  }
  function updateWatchers(view: RoomView) {
    setIfChanged(lobbyWatchers, "hidden", view.lobby.watchersHidden);
    watchers.update(
      view.lobby.watchers.map((seat) => ({
        id: seat.id,
        name: seat.name,
        status: seat.status,
        avatar: "watcher",
        host: seat.host,
      })),
    );
    for (const seat of view.lobby.watchers) {
      const row = watchers.row(seat.id);
      if (!row) continue;
      const remove = watcherRemoves.get(seat.id) ?? createKickButton(seat.id);
      if (remove.parentElement !== row) row.append(remove);
      showRemove(remove, seat.remove);
    }
    for (const [watcherId, button] of watcherRemoves)
      if (!view.lobby.watchers.some((seat) => seat.id === watcherId)) {
        button.remove();
        watcherRemoves.delete(watcherId);
      }
  }
  return { lobbyWatchers, updateWatchers };
}
function paintCard(row: ScoreCard, p: StandingView) {
  row.confirms = p.remove.confirms;
  if (row.shown !== `${p.name}${p.points}`) {
    row.shown = `${p.name}${p.points}`;
    row.label.className = "online-score-label";
    row.label.replaceChildren(
      node("span", p.name, "online-score-name"),
      node("span", p.points, "online-score-points"),
    );
  }
  setIfChanged(row.label, "title", p.title);
  setAttributeIfChanged(row.label, "aria-label", p.title);
  row.entry.style.color = p.color;
  row.entry.style.setProperty("--rider-color", p.color);
  row.entry.classList.toggle("out", p.out);
  row.entry.style.order = String(p.rank);
  setIfChanged(row.entry.dataset, "rank", String(p.rank));
  row.entry.classList.toggle("leader", p.leader);
  row.entry.style.setProperty("--lead", p.lead);
  if (row.avatar !== p.avatarId) {
    const head = createAvatarPortrait(p.avatarId);
    row.head.replaceWith(head);
    row.head = head;
    row.avatar = p.avatarId;
  }
}
export function createRoomRoster({ command, local }: RosterActions) {
  const lobbyRoster = createRoster({
    emptyText: "Your crew belongs here. Share the code to get started.",
    avatar: (avatarId) => createAvatarPortrait(avatarId as AvatarId),
    classes: {
      root: "room-riders",
      empty: "room-empty",
      row: "room-rider",
      info: "",
      name: "",
      status: "",
      host: "host-badge",
    },
  });
  const lobbyRiders = lobbyRoster.element;
  const lobbyCount = node("span", "Waiting for riders");
  const buttons = createRemoveButtons();
  const { removeTapped, showRemove } = buttons;
  const { lobbyWatchers, updateWatchers } = createWatcherRoster(
    command,
    buttons,
  );
  lobbyRiders.append(lobbyWatchers);

  let latestWatchers: readonly { id: string; name: string }[] = [];
  const roster = node("div", "", "online-roster");
  const rosterEntries = new Map<string, ScoreCard>();

  function updateLobby(view: RoomView, switchButton: HTMLButtonElement) {
    setIfChanged(lobbyCount, "textContent", view.lobby.count);
    lobbyRoster.update(
      view.lobby.riders.map((p) => ({
        id: p.id,
        slot: p.slot,
        name: p.name,
        status: p.status,
        color: p.color,
        avatar: p.avatarId,
        host: p.host,
      })),
    );
    showSwitch(switchButton, view.actions.switchSide);
    latestWatchers = view.lobby.watchers;
    updateWatchers(view);
  }

  function addCard(p: StandingView) {
    const entry = node("span", "", "online-score-card"),
      label = node("span"),
      head = createAvatarPortrait(p.avatarId),
      remove = node("button", "×", "room-remove"),
      memberId = p.id;
    entry.append(head, label, remove);
    // The same button frees an AI seat and sends a friend home; which command it is follows from who sits there.
    remove.onclick = () =>
      removeTapped(
        remove,
        { confirms: rosterEntries.get(memberId)?.confirms === true },
        () =>
          command(
            rosterEntries.get(memberId)?.confirms
              ? { type: "kick", id: memberId }
              : { type: "bot", action: "remove", id: memberId },
          ),
      );
    const row = {
      entry,
      label,
      head,
      avatar: p.avatarId,
      remove,
      confirms: p.remove.confirms,
      shown: "",
    };
    rosterEntries.set(p.id, row);
    roster.append(entry);
    return row;
  }

  function updateStandings(
    state: WorldView,
    view: RoomView,
    { lobbyCard }: RoomScreen,
  ) {
    for (const [playerId, row] of rosterEntries)
      if (!state.players.some((p) => p.id === playerId)) {
        row.entry.remove();
        rosterEntries.delete(playerId);
      }
    // Standings: cards are ordered with CSS `order`, so the DOM and its handlers stay put.
    for (const p of view.standings) {
      const row = rosterEntries.get(p.id) ?? addCard(p);
      paintCard(row, p);
      const removeParent = lobbyCard ? lobbyRoster.row(p.id)! : row.entry;
      if (row.remove.parentElement !== removeParent)
        removeParent.append(row.remove);
      showRemove(
        row.remove,
        local(p.id) ? { ...p.remove, hidden: true } : p.remove,
      );
    }
  }
  return {
    roster,
    lobbyRoster,
    lobbyRiders,
    lobbyCount,
    lobbyWatchers,
    rosterEntries,
    watcherName: (id: string) =>
      latestWatchers.find((seat) => seat.id === id)?.name,
    updateLobby,
    updateStandings,
  };
}
