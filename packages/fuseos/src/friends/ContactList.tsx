import type { MenuPosition } from "../windows/menuPosition";
import { menuPositionAt } from "../windows/menuPosition";
import type { Buddy } from "./presenceService";
import { BuddyIcon } from "./messengerArt";
import type { FriendsViewModel } from "./useFriendsViewModel";
/** What follows a name in the list, in brackets the way 1999 did it: "(Away)", "(Playing Fuseball)". */
function nameSuffix(buddy: Buddy, vm: FriendsViewModel): string | undefined {
  if (buddy.status === "away") return "(Away)";
  if (buddy.status === "playing" && buddy.room)
    return `(Playing ${vm.gameName(buddy.room.gameId)})`;
  return undefined;
}

function BuddyRow({
  buddy,
  vm,
  selected,
  onSelect,
  onOpen,
  onMenu,
}: {
  buddy: Buddy;
  vm: FriendsViewModel;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onMenu: (position: MenuPosition) => void;
}) {
  const suffix = nameSuffix(buddy, vm);
  const detail =
    buddy.status === "playing" && buddy.room
      ? `Playing ${vm.gameName(buddy.room.gameId)} · room ${buddy.room.code}`
      : (buddy.statusLine ??
        (buddy.lastSeen !== undefined
          ? `Last seen ${vm.lastSeen(buddy.lastSeen)}`
          : undefined));
  return (
    <li>
      <button
        type="button"
        data-testid={`buddy-${buddy.publicId}`}
        className={`flat msn-buddy${selected ? " msn-buddy-selected" : ""}`}
        aria-pressed={selected}
        title={detail}
        onClick={onSelect}
        onDoubleClick={onOpen}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onOpen();
          }
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          onSelect();
          onMenu(menuPositionAt(event));
        }}
      >
        <BuddyIcon status={buddy.status} />
        <span className="msn-buddy-name">
          <span className={buddy.status === "offline" ? "msn-offline" : ""}>
            {buddy.name}
          </span>
          {suffix ? <span className="msn-buddy-suffix"> {suffix}</span> : null}
          {detail ? <span className="msn-buddy-detail">{detail}</span> : null}
        </span>
      </button>
    </li>
  );
}

function GroupHeader({
  label,
  count,
  open,
  onToggle,
}: {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="flat msn-group"
      aria-expanded={open}
      onClick={onToggle}
    >
      <span className="msn-group-toggle" aria-hidden="true">
        {open ? "▲" : "▼"}
      </span>
      <span>
        {label} ({count})
      </span>
    </button>
  );
}

function Requests({ vm }: { vm: FriendsViewModel }) {
  const { snapshot } = vm;
  if (!snapshot.incoming.length && !snapshot.outgoing.length) return null;
  return (
    <section aria-label="Requests" className="msn-requests">
      <h3>Requests</h3>
      <ul>
        {snapshot.incoming.map((card) => (
          <li key={card.publicId}>
            <span className="min-w-0 flex-1 truncate">
              <b>{card.name}</b> wants to be your friend
            </span>
            <button
              type="button"
              aria-label={`Accept ${card.name}`}
              onClick={() => void vm.addFriend(card.publicId)}
            >
              Accept
            </button>
            <button
              type="button"
              aria-label={`Decline ${card.name}`}
              onClick={() => vm.removeFriend(card.publicId)}
            >
              Decline
            </button>
          </li>
        ))}
        {snapshot.outgoing.map((card) => (
          <li key={card.publicId}>
            <span className="min-w-0 flex-1 truncate text-gray-600">
              Waiting for <b>{card.name}</b>
            </span>
            <button
              type="button"
              aria-label={`Cancel request to ${card.name}`}
              onClick={() => vm.removeFriend(card.publicId)}
            >
              Cancel
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ContactListNote({ vm }: { vm: FriendsViewModel }) {
  const { snapshot } = vm;
  return !snapshot.loaded ? (
    <p className="msn-list-note" role="status">
      {snapshot.error
        ? "Could not load your contacts."
        : "Loading your contacts..."}
    </p>
  ) : snapshot.buddies.length === 0 ? (
    <p className="msn-list-note">
      No contacts yet. Press Add and search for a friend by name, or send yours
      to a friend.
    </p>
  ) : null;
}

interface ContactListProps {
  vm: FriendsViewModel;
  selectedId: string | undefined;
  setSelectedId: (id: string) => void;
  openChat: (buddy: Buddy) => void;
  buddyMenu: (buddy: Buddy, position: MenuPosition) => void;
  toggleGroup: (key: string) => void;
  closedGroups: ReadonlySet<string>;
}
export function ContactList({
  vm,
  selectedId,
  setSelectedId,
  openChat,
  buddyMenu,
  closedGroups,
  toggleGroup,
}: ContactListProps) {
  const { snapshot } = vm;
  const online = snapshot.buddies
    .filter((buddy) => buddy.status !== "offline")
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) || a.publicId.localeCompare(b.publicId),
    );
  const offline = vm.groups.find(
    (group) => group.status === "offline",
  )!.buddies;
  const rows = (buddies: Buddy[]) =>
    buddies.map((buddy) => (
      <BuddyRow
        key={buddy.publicId}
        buddy={buddy}
        vm={vm}
        selected={buddy.publicId === selectedId}
        onSelect={() => setSelectedId(buddy.publicId)}
        onOpen={() => openChat(buddy)}
        onMenu={(position) => buddyMenu(buddy, position)}
      />
    ));

  return (
    <div className="msn-contact-list">
      <Requests vm={vm} />
      <ContactListNote vm={vm} />
      {snapshot.loaded ? (
        <>
          <GroupHeader
            label="Online"
            count={online.length}
            open={!closedGroups.has("online")}
            onToggle={() => toggleGroup("online")}
          />
          {closedGroups.has("online") ? null : (
            <ul aria-label="Online">{rows(online)}</ul>
          )}
          <GroupHeader
            label="Not Online"
            count={offline.length}
            open={!closedGroups.has("offline")}
            onToggle={() => toggleGroup("offline")}
          />
          {closedGroups.has("offline") ? null : (
            <ul aria-label="Not Online">{rows(offline)}</ul>
          )}
        </>
      ) : null}
    </div>
  );
}
