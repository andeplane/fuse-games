import { useContext, useRef, useState, type RefObject } from "react";

import { ContextMenu } from "../windows/ContextMenu";
import type { ContextMenuItem } from "../windows/ContextMenu";
import { MenuBar } from "../windows/MenuBar";
import type { MenuPosition } from "../windows/menuPosition";
import { useWindowCommands } from "../windows/useWindowCommands";

import { FriendsDepsContext } from "./friendsDepsContext";
import { BuddyIcon, FuseMessengerMark, ToolbarIcon } from "./messengerArt";
import "./messenger.css";
import { MessengerGameContext } from "./MessengerGameContext";
import type { Buddy, BuddyStatus } from "./presenceService";
import { STATUS_LABEL } from "./presenceService";
import { AddFriendForm } from "./AddFriendForm";
import { ContactList } from "./ContactList";
import { contactActions, friendMenus } from "./friendActions";
import type { FriendsViewModel } from "./useFriendsViewModel";
import { useFriendsViewModel } from "./useFriendsViewModel";

export type FriendsWindowProps = { windowId: string };

/** The coloured dot ICQ put beside a name; a title says the state for a screen reader and a tooltip. */
export function StatusDot({ status }: { status: BuddyStatus }) {
  const colour: Record<BuddyStatus, string> = {
    online: "#19a319",
    away: "#e0b000",
    playing: "#1084d0",
    offline: "#8a8a8a",
  };
  return (
    <span
      role="img"
      aria-label={STATUS_LABEL[status]}
      title={STATUS_LABEL[status]}
      data-status={status}
      className="inline-block h-2.5 w-2.5 shrink-0 border border-black"
      style={{
        backgroundColor: colour[status],
        borderRadius: status === "playing" ? 0 : "50%",
      }}
    />
  );
}

function SignedOut({ vm }: { vm: FriendsViewModel }) {
  const restoring = vm.snapshot.account.kind === "restoring";
  return (
    <div className="msn-signed-out">
      <FuseMessengerMark size={56} />
      <p className="msn-signin-title">Fuse Messenger</p>
      <p>
        Chat with friends, see what they are playing, and invite them to a game.
        One sign-in connects you across this desktop and every game.
      </p>
      <button
        type="button"
        className="default"
        disabled={vm.busy || restoring}
        onClick={vm.signIn}
      >
        {restoring ? "Signing in..." : "Sign in to Fuse world"}
      </button>
      <p className="msn-signin-note">Uses your Google account.</p>
      {vm.capabilities.demo ? (
        <button
          type="button"
          className="flat text-[10px] underline"
          style={{ minWidth: 0 }}
          onClick={() => vm.setDemo(true)}
        >
          No account? Try the demo buddy list
        </button>
      ) : null}
    </div>
  );
}

function Invitations({ vm }: { vm: FriendsViewModel }) {
  const { snapshot } = vm;
  if (!snapshot.invites.length) return null;
  return (
    <ul className="msn-invites" aria-label="Invites">
      {snapshot.invites.map((invite) => (
        <li key={invite.id}>
          <span className="min-w-0 flex-1 truncate">
            <b>{invite.from.name}</b> invited you to{" "}
            {vm.gameName(invite.gameId)} ({invite.code})
          </span>
          <button
            type="button"
            onClick={() => vm.joinRoom(invite.gameId, invite.code)}
          >
            Join
          </button>
          <button
            type="button"
            aria-label={`Dismiss invite from ${invite.from.name}`}
            onClick={() => vm.dismissInvite(invite.id)}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

function MessengerFooter({
  vm,
  myState,
}: {
  vm: FriendsViewModel;
  myState: string;
}) {
  const { snapshot } = vm;
  const signedIn = snapshot.account.kind === "signed-in";
  return (
    <>
      <div className="msn-brand" aria-hidden="true">
        <FuseMessengerMark size={30} />
        <span className="msn-brand-fuse">fuse</span>
        <span className="msn-brand-word">Messenger</span>
      </div>
      {vm.actionError || snapshot.error ? (
        <p className="msn-error" role="alert">
          {vm.actionError ?? snapshot.error}
        </p>
      ) : null}
      <div className="status-bar">
        <p className="status-bar-field msn-statusbar">
          <BuddyIcon status={signedIn ? "online" : "offline"} />
          {signedIn
            ? `${myState} · ${vm.onlineCount} of ${snapshot.buddies.length} buddies online${snapshot.loading ? " · refreshing" : ""}`
            : "Signed out"}
        </p>
      </div>
    </>
  );
}

function MessengerAccount({
  vm,
  myState,
  statusButton,
  statusMenu,
  copyId,
  copied,
}: {
  vm: FriendsViewModel;
  myState: string;
  statusButton: RefObject<HTMLButtonElement>;
  statusMenu: () => void;
  copyId: () => void;
  copied: boolean;
}) {
  const { snapshot } = vm;
  const demo = snapshot.mode === "demo";
  const accountName =
    snapshot.account.kind === "signed-in" ? snapshot.account.name : "";
  return (
    <>
      <div className="msn-my-status">
        <BuddyIcon status={snapshot.suspended ? "playing" : "online"} />
        <div className="msn-my-status-text">
          <button
            ref={statusButton}
            type="button"
            className="flat msn-status-button"
            aria-haspopup="menu"
            aria-label={`My status: ${myState}`}
            onClick={statusMenu}
          >
            <b>{snapshot.me?.name ?? accountName}</b> ({myState}
            {demo ? ", demo" : ""}) <span aria-hidden="true">▾</span>
          </button>
          {snapshot.me ? (
            <button
              type="button"
              className="flat msn-link"
              onClick={copyId}
              aria-label="Copy your player id"
              title="Friends add you with this id. Click to copy it."
            >
              ✉ My player id:{" "}
              <code data-testid="my-public-id">{snapshot.me.publicId}</code>
              {copied ? " (copied)" : ""}
            </button>
          ) : null}
        </div>
      </div>
      {snapshot.suspended ? (
        <p className="msn-banner-note" role="status">
          A game window is open: it reports where you are, and the list updates
          again when it closes.
        </p>
      ) : null}
    </>
  );
}

function toggleMembership(current: ReadonlySet<string>, key: string) {
  const next = new Set(current);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** Fuse Messenger: a late-90s buddy list. Double-click a buddy for an Instant Message window. */
export function FriendsWindow({ windowId }: FriendsWindowProps) {
  const vm = useFriendsViewModel();
  const commands = useWindowCommands();
  const deps = useContext(FriendsDepsContext);
  const game = useContext(MessengerGameContext);
  const [menu, setMenu] = useState<{
    items: ContextMenuItem[];
    label: string;
    position: MenuPosition;
  }>();
  const [selectedId, setSelectedId] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [closedGroups, setClosedGroups] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [wantToOpen, setWantToOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string>();
  const statusButton = useRef<HTMLButtonElement>(null);
  const { snapshot } = vm;
  const signedIn = snapshot.account.kind === "signed-in";

  const demo = snapshot.mode === "demo";
  const selected = snapshot.buddies.find(
    (buddy) => buddy.publicId === selectedId,
  );
  const myState = snapshot.suspended ? "In a game" : "Online";

  const { openChat, joinGame, inviteToGame } = contactActions(
    vm,
    commands,
    game,
    setNotice,
  );
  const copyId = () => {
    const id = snapshot.me?.publicId;
    if (!id) return;
    void deps.copyText(id).then(() => {
      setCopied(true);
      deps.schedule(() => setCopied(false), 2_000);
    });
  };
  const toggleGroup = (key: string) =>
    setClosedGroups((current) => toggleMembership(current, key));

  const menus = friendMenus({
    vm,
    commands,
    windowId,
    openChat,
    joinGame,
    inviteToGame,
    selected,
    setAdding,
    copyId,
  });
  const buddyMenu = (buddy: Buddy, position: MenuPosition) =>
    setMenu({
      label: `${buddy.name} menu`,
      position,
      items: [
        {
          label: "Send an Instant Message",
          bold: true,
          disabled: demo,
          onSelect: () => openChat(buddy),
        },
        {
          label: "Invite to my game",
          disabled: demo || !game.currentGame,
          onSelect: () => void inviteToGame(buddy),
        },
        {
          label: "Join game",
          bold: false,
          disabled: !buddy.room,
          onSelect: () => joinGame(buddy),
        },
        { separator: true },
        {
          label: "Remove friend",
          onSelect: () => vm.removeFriend(buddy.publicId),
        },
      ],
    });
  const statusMenu = () => {
    const box = statusButton.current?.getBoundingClientRect();
    setMenu({
      label: "My status",
      position: { x: box?.left ?? 0, y: box?.bottom ?? 0 },
      items: [
        { label: myState, checked: true },
        { separator: true },
        {
          label: "Copy my player id",
          disabled: !snapshot.me,
          onSelect: copyId,
        },
        { label: "Sign out", disabled: vm.busy, onSelect: vm.signOut },
      ],
    });
  };
  return (
    <div
      className="msn-root flex h-full min-h-0 flex-col"
      data-testid="friends-window"
    >
      <MenuBar menus={menus} />
      {signedIn ? (
        <>
          <div className="msn-bigbar" role="toolbar" aria-label="Messenger">
            <button
              type="button"
              className="flat msn-bigbutton"
              onClick={() => setAdding(true)}
              title="Add a Contact"
            >
              <ToolbarIcon art="add" />
              <span>Add</span>
            </button>
            <button
              type="button"
              className="flat msn-bigbutton"
              onClick={() => openChat(selected)}
              title="Send an Instant Message"
            >
              <ToolbarIcon art="send" />
              <span>Send</span>
            </button>
            <button
              type="button"
              className="flat msn-bigbutton"
              onClick={() => void inviteToGame(selected)}
              title="Invite a contact to your game room"
            >
              <ToolbarIcon art="invite" />
              <span>Invite</span>
            </button>
            <button
              type="button"
              className="flat msn-bigbutton"
              onClick={() => joinGame(selected)}
              title="Join a contact's game"
            >
              <ToolbarIcon art="join" />
              <span>Join</span>
            </button>
          </div>
          <MessengerAccount
            vm={vm}
            myState={myState}
            statusButton={statusButton}
            statusMenu={statusMenu}
            copyId={copyId}
            copied={copied}
          />
          <Invitations vm={vm} />
          {adding ? (
            <AddFriendForm
              key={`${vm.snapshot.mode}:${vm.snapshot.me?.publicId ?? vm.snapshot.account.kind}`}
              vm={vm}
              onDone={() => setAdding(false)}
            />
          ) : null}
          <ContactList
            vm={vm}
            selectedId={selectedId}
            setSelectedId={setSelectedId}
            openChat={openChat}
            buddyMenu={buddyMenu}
            toggleGroup={toggleGroup}
            closedGroups={closedGroups}
          />
          {notice ? (
            <p className="msn-chat-notice" role="status">
              {notice}
            </p>
          ) : null}
          <section className="msn-want-to" aria-label="I want to">
            <button
              type="button"
              className="flat msn-want-to-header"
              aria-expanded={wantToOpen}
              onClick={() => setWantToOpen((open) => !open)}
            >
              <span className="msn-group-toggle" aria-hidden="true">
                {wantToOpen ? "▼" : "▲"}
              </span>
              I want to...
            </button>
            {wantToOpen ? (
              <ul>
                <li>
                  <button
                    type="button"
                    className="flat"
                    onClick={() => setAdding(true)}
                  >
                    <span className="msn-want-icon" aria-hidden="true">
                      +
                    </span>
                    Add a Contact
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="flat"
                    onClick={() => openChat(selected)}
                  >
                    <span className="msn-want-icon" aria-hidden="true">
                      ✎
                    </span>
                    Send an Instant Message
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="flat"
                    onClick={() => void inviteToGame(selected)}
                  >
                    <span className="msn-want-icon" aria-hidden="true">
                      ►
                    </span>
                    Invite a Friend to my Game
                  </button>
                </li>
                <li>
                  <button type="button" className="flat" onClick={copyId}>
                    <span className="msn-want-icon" aria-hidden="true">
                      ✉
                    </span>
                    Give a Friend my Player Id
                  </button>
                </li>
              </ul>
            ) : null}
          </section>
        </>
      ) : (
        <SignedOut vm={vm} />
      )}
      <MessengerFooter vm={vm} myState={myState} />
      {menu ? (
        <ContextMenu
          label={menu.label}
          position={menu.position}
          items={menu.items}
          onClose={() => setMenu(undefined)}
        />
      ) : null}
    </div>
  );
}
