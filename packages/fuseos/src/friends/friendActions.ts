import type { MenuDef } from "../windows/MenuBar";
import type { WindowCommands } from "../windows/useWindowCommands";
import type { Buddy } from "./presenceService";
import type { MessengerGame } from "./MessengerGameContext";
import type { FriendsViewModel } from "./useFriendsViewModel";
function createInvitation(
  snapshot: FriendsViewModel["snapshot"],
  commands: WindowCommands,
  game: MessengerGame,
  setNotice: (message: string | undefined) => void,
) {
  const demo = snapshot.mode === "demo";
  return async (buddy: Buddy | undefined) => {
    if (!buddy || !snapshot.me || demo) {
      commands.showInfo(
        "Invite to a game",
        "Click a contact in the list first, then press Invite.",
      );
      return;
    }
    if (!game.currentGame) {
      commands.showInfo(
        "Invite to a game",
        "Open a game and join a room first; then invite friends into it from here.",
      );
      return;
    }
    setNotice(undefined);
    try {
      await game.invite(buddy.publicId, snapshot.me.publicId);
      setNotice(`Invited ${buddy.name} to your game.`);
    } catch (failure) {
      setNotice(
        failure instanceof Error ? failure.message : "Invitation not sent.",
      );
    }
  };
}

export function contactActions(
  vm: FriendsViewModel,
  commands: WindowCommands,
  game: MessengerGame,
  setNotice: (message: string | undefined) => void,
) {
  const { snapshot } = vm;
  const demo = snapshot.mode === "demo";
  const openChat = (buddy: Buddy | undefined) => {
    if (!buddy) {
      commands.showInfo(
        "Send an Instant Message",
        "Click a contact in the list first, then press Send. Double-clicking a name opens a conversation too.",
      );
      return;
    }
    if (demo) {
      commands.showInfo(
        "Demo contacts",
        "Demo buddies cannot chat. Switch off File > Demo buddies and sign in to chat with your real friends.",
      );
      return;
    }
    if (snapshot.account.kind !== "signed-in" || !snapshot.me) return;
    commands.open({
      kind: "im",
      accountId: snapshot.me.publicId,
      buddyId: buddy.publicId,
      name: buddy.name,
    });
  };
  const joinGame = (buddy: Buddy | undefined) => {
    if (buddy?.room) vm.joinRoom(buddy.room.gameId, buddy.room.code);
    else
      commands.showInfo(
        "Join a game",
        buddy
          ? `${buddy.name} is not in a game room right now.`
          : "Click a contact who is playing, then press Join.",
      );
  };
  const inviteToGame = createInvitation(snapshot, commands, game, setNotice);
  return { openChat, joinGame, inviteToGame };
}

type MenuActions = ReturnType<typeof contactActions> & {
  vm: FriendsViewModel;
  commands: WindowCommands;
  windowId: string;
  selected: Buddy | undefined;
  setAdding: (value: boolean) => void;
  copyId: () => void;
};
export function friendMenus({
  vm,
  commands,
  windowId,
  openChat,
  joinGame,
  inviteToGame,
  selected,
  setAdding,
  copyId,
}: MenuActions): MenuDef[] {
  const { snapshot } = vm;
  const signedIn = snapshot.account.kind === "signed-in";
  const demo = snapshot.mode === "demo";
  return [
    {
      label: "File",
      items: [
        signedIn
          ? { label: "Sign out", onSelect: vm.signOut, disabled: vm.busy }
          : { label: "Sign in...", onSelect: vm.signIn, disabled: vm.busy },
        { label: "Refresh", onSelect: vm.refresh, disabled: !signedIn },
        { separator: true },
        {
          label: "Demo buddies",
          checked: demo,
          disabled: !vm.capabilities.demo,
          onSelect: () => vm.setDemo(!demo),
        },
        { separator: true },
        { label: "Close", onSelect: () => commands.close(windowId) },
      ],
    },
    {
      label: "Actions",
      items: [
        {
          label: "Send an Instant Message",
          disabled: !signedIn,
          onSelect: () => openChat(selected),
        },
        {
          label: "Add a Contact...",
          disabled: !signedIn,
          onSelect: () => setAdding(true),
        },
        {
          label: "Invite to my game",
          disabled: !signedIn,
          onSelect: () => void inviteToGame(selected),
        },
        {
          label: "Join game",
          disabled: !selected?.room,
          onSelect: () => joinGame(selected),
        },
        { separator: true },
        {
          label: "Remove contact",
          disabled: !selected,
          onSelect: () => selected && vm.removeFriend(selected.publicId),
        },
      ],
    },
    {
      label: "Tools",
      items: [
        {
          label: "Copy my player id",
          disabled: !snapshot.me,
          onSelect: copyId,
        },
      ],
    },
    {
      label: "Help",
      items: [
        {
          label: "About Fuse Messenger",
          onSelect: () =>
            commands.showInfo(
              "About Fuse Messenger",
              "Friends from every Fuse game, in one list. Search for a contact by name, send a request, and double-click their name to chat once accepted. You can also paste a player id. A message from a friend opens its own window.\n\nYour Fuse world account is shared with the games. Contacts refresh every 20 seconds and an open conversation every few seconds. Messages are plain text; a conversation keeps up to 80 messages from the last seven days. Removing a friend clears that conversation.",
            ),
        },
      ],
    },
  ];
}
