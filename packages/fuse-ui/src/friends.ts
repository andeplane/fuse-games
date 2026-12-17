import type { DialogPart } from "./dialog.js";
import type { PartClasses } from "./dom.js";
import {
  friendsShell,
  renderBanner,
  notifications,
  connectForm,
} from "./friends-shell.js";

/**
 * The friends dialog and the ADD FRIEND button that goes wherever other players are listed. The game owns the data
 * (a `FriendsPanelState` it renders on every change) and the actions; this owns the DOM. Everything a server or
 * another player supplied is written with textContent, never as markup. The dialog is rebuilt only when its state
 * changed, so a poll that brought nothing new moves no focus.
 */
export interface FriendsPanelCard {
  publicId: string;
  name: string;
  avatarId?: string;
}
export interface FriendsPanelFriend extends FriendsPanelCard {
  online: boolean;
  room?: { code: string; gameId: string };
}
export interface FriendsPanelInvite {
  id: string;
  from: FriendsPanelCard;
  code: string;
  gameId: string;
  at: number;
}
export type FriendsPanelRelation =
  "you" | "friend" | "incoming" | "outgoing" | "none";
export interface FriendsPanelView {
  me: FriendsPanelCard;
  friends: FriendsPanelFriend[];
  incoming: FriendsPanelCard[];
  outgoing: FriendsPanelCard[];
  invites: FriendsPanelInvite[];
  roomPlayers?: (FriendsPanelCard & { memberId: string })[];
}
export type FriendsNotifications = "unsupported" | "off" | "on" | "denied";
export interface FriendsPanelState {
  signedIn: boolean;
  view?: FriendsPanelView;
  loading: boolean;
  error?: string;
  /** The room this device is in, where friends can be invited; a friend already there gets no INVITE. */
  roomCode?: string;
  notifications: FriendsNotifications;
}
export interface FriendsPanelActions {
  add(publicId: string): void;
  remove(publicId: string): void;
  invite(publicIds: readonly string[]): void;
  join(code: string, gameId: string): void;
  dismiss(inviteId: string): void;
  notifications(enable: boolean): void;
  /** Called when the dialog opens, so the list is fresh. */
  refresh(): void;
  /** Offered when signed out; omit for a game without sign-in. */
  signIn?(): void;
}
export interface FriendsText {
  title: string;
  button: string;
  signedOut: string;
  signIn: string;
  empty: string;
  loading: string;
  online: string;
  offline: string;
  /** `{code}` is the room code. */
  inRoom: string;
  requests: string;
  sent: string;
  invites: string;
  /** `{name}` and `{code}`. */
  invited: string;
  inviteAll: string;
  notificationsOn: string;
  notificationsOff: string;
  notificationsDenied: string;
  add: string;
  accept: string;
  decline: string;
  cancel: string;
  friends: string;
  remove: string;
  invite: string;
  join: string;
  you: string;
}
export type FriendsPart =
  | "button"
  | "body"
  | "note"
  | "error"
  | "section"
  | "heading"
  | "list"
  | "row"
  | "info"
  | "name"
  | "status"
  | "actions"
  | "action"
  | "primary"
  | "friend"
  | "banner"
  | "bannerText";

export interface FriendsPanelOptions {
  on: FriendsPanelActions;
  /** Draws a player's head for its avatar id. Omit for rows without heads. */
  avatar?: (id: string) => HTMLElement;
  text?: Partial<FriendsText>;
  classes?: PartClasses<FriendsPart>;
  dialogClasses?: PartClasses<DialogPart>;
  document?: Document;
}
export interface FriendsPanel {
  /** The header button: FRIENDS, with how many are online. */
  button: HTMLButtonElement;
  dialog: HTMLDialogElement;
  /** The newest invite, with JOIN, for the game to place where a player sees it. Hidden when there is none. */
  banner: HTMLElement;
  render(state: FriendsPanelState): void;
  /**
   * A button for another listed player: ADD FRIEND, ACCEPT, SENT or FRIENDS by their relation to this account,
   * kept current on every render for as long as it is on the page. Hidden for the account itself.
   */
  friendButton(publicId: string): HTMLButtonElement;
  open(): void;
}

type Panel = ReturnType<typeof friendsShell>;
type View = NonNullable<FriendsPanelState["view"]>;
function relation(
  view: FriendsPanelState["view"],
  publicId: string,
): FriendsPanelRelation {
  if (!view) return "none";
  if (view.me.publicId === publicId) return "you";
  if (view.friends.some((f) => f.publicId === publicId)) return "friend";
  if (view.incoming.some((f) => f.publicId === publicId)) return "incoming";
  if (view.outgoing.some((f) => f.publicId === publicId)) return "outgoing";
  return "none";
}
function styleFriendButton(
  entry: { button: HTMLButtonElement },
  relation: FriendsPanelRelation,
  text: FriendsText,
) {
  const label = (relation: FriendsPanelRelation): string =>
    relation === "friend"
      ? text.friends
      : relation === "incoming"
        ? text.accept
        : relation === "outgoing"
          ? text.sent
          : text.add;
  const hidden = relation === "you";
  if (entry.button.hidden !== hidden) entry.button.hidden = hidden;
  const next = label(relation);
  if (entry.button.textContent !== next) entry.button.textContent = next;
  if (entry.button.dataset.relation !== relation)
    entry.button.dataset.relation = relation;
  const disabled = relation === "friend";
  if (entry.button.disabled !== disabled) entry.button.disabled = disabled;
}
function friendActions(panel: Panel, readState: () => FriendsPanelState) {
  const { on, node, c, open, text } = panel;
  const relationOf = (publicId: string) => relation(readState().view, publicId);
  // Every ADD FRIEND button handed out, pruned once it has left the page (and had one render's time to be put on it).
  const handed: { button: HTMLButtonElement; publicId: string; at: number }[] =
    [];
  let renders = 0;
  const refreshHanded = () => {
    for (let i = handed.length - 1; i >= 0; i--) {
      const entry = handed[i]!;
      if (!entry.button.isConnected && entry.at < renders) handed.splice(i, 1);
      else styleFriendButton(entry, relationOf(entry.publicId), text);
    }
  };
  function friendButtonFor(publicId: string): HTMLButtonElement {
    const result = node("button", "", c("friend"));
    result.type = "button";
    result.dataset.publicId = publicId;
    result.onclick = () => {
      if (!readState().signedIn) {
        open();
        return;
      }
      const relation = relationOf(publicId);
      if (relation === "outgoing") on.remove(publicId);
      else if (relation === "none" || relation === "incoming") on.add(publicId);
    };
    const entry = { button: result, publicId, at: renders };
    handed.push(entry);
    styleFriendButton(entry, relationOf(entry.publicId), text);
    return result;
  }
  return {
    friendButtonFor,
    advance() {
      renders++;
    },
    refreshHanded,
  };
}
function roomPlayersSection(
  { node, c }: Panel,
  view: View,
  parts: Node[],
  friendButtonFor: FriendsPanel["friendButton"],
) {
  const roomPlayers =
    view.roomPlayers?.filter(
      (player) => player.publicId !== view.me.publicId,
    ) ?? [];
  if (roomPlayers.length) {
    const section = node("section", "", c("section"));
    section.append(node("h3", "IN THIS ROOM", c("heading")));
    for (const player of roomPlayers) {
      const row = node("div", "", c("row"));
      row.append(
        node("span", player.name, c("name")),
        friendButtonFor(player.publicId),
      );
      section.append(row);
    }
    parts.push(section);
  }
}
interface Roster {
  panel: Panel;
  view: View;
  state: FriendsPanelState;
  parts: Node[];
}
function inviteAll({
  panel: { action, on, text },
  view,
  state,
  parts,
}: Roster) {
  const invitable = view.friends.filter(
    (friend) => friend.online && friend.room?.code !== state.roomCode,
  );
  if (state.roomCode) {
    const all = action(text.inviteAll, "primary", () =>
      on.invite(invitable.map((friend) => friend.publicId)),
    );
    all.disabled = invitable.length === 0;
    parts.push(all);
  }
  return invitable;
}
function pending({
  panel: { action, on, text, section, row },
  view,
  state,
  parts,
}: Roster) {
  if (view.invites.length)
    parts.push(
      section(
        text.invites,
        view.invites.map((invite) =>
          row(
            invite.from,
            text.invited
              .replace("{name}", "")
              .replace("{code}", invite.code)
              .trim(),
            [
              ...(invite.code === state.roomCode
                ? []
                : [
                    action(text.join, "primary", () =>
                      on.join(invite.code, invite.gameId),
                    ),
                  ]),
              action("✕", "action", () => on.dismiss(invite.id)),
            ],
          ),
        ),
      ),
    );
  if (view.incoming.length)
    parts.push(
      section(
        text.requests,
        view.incoming.map((card) =>
          row(card, "", [
            action(text.accept, "primary", () => on.add(card.publicId)),
            action(text.decline, "action", () => on.remove(card.publicId)),
          ]),
        ),
      ),
    );
}
function friendList(
  {
    panel: { action, on, text, section, row, node, c },
    view,
    state,
    parts,
  }: Roster,
  invitable: View["friends"],
) {
  if (view.friends.length)
    parts.push(
      section(
        "",
        view.friends.map((friend) => {
          const status = !friend.online
            ? text.offline
            : friend.room
              ? text.inRoom.replace("{code}", friend.room.code)
              : text.online;
          const actions: HTMLElement[] = [];
          if (
            friend.online &&
            friend.room &&
            friend.room.code !== state.roomCode
          )
            actions.push(
              action(text.join, "primary", () =>
                on.join(friend.room!.code, friend.room!.gameId),
              ),
            );
          if (state.roomCode && invitable.includes(friend))
            actions.push(
              action(text.invite, "primary", () =>
                on.invite([friend.publicId]),
              ),
            );
          actions.push(
            action(text.remove, "action", () => on.remove(friend.publicId)),
          );
          const entry = row(friend, status, actions);
          entry.dataset.online = String(friend.online);
          return entry;
        }),
      ),
    );
  else parts.push(node("p", text.empty, c("note")));
  if (view.outgoing.length)
    parts.push(
      section(
        text.sent,
        view.outgoing.map((card) =>
          row(card, "", [
            action(text.cancel, "action", () => on.remove(card.publicId)),
          ]),
        ),
      ),
    );
}
function renderFriends(
  panel: Panel,
  state: FriendsPanelState,
  friendButtonFor: FriendsPanel["friendButton"],
) {
  const { node, c, text, on, action, body } = panel;
  const parts: Node[] = [];
  if (state.error) parts.push(node("p", state.error, c("error")));
  if (!state.signedIn) {
    parts.push(node("p", text.signedOut, c("note")));
    if (on.signIn)
      parts.push(action(text.signIn, "primary", () => on.signIn!()));
    body.replaceChildren(...parts);
    return;
  }
  const view = state.view;
  if (!view) {
    if (!state.error) parts.push(node("p", text.loading, c("note")));
    body.replaceChildren(...parts);
    return;
  }
  notifications(panel, state, parts);
  connectForm(panel, view, parts);
  roomPlayersSection(panel, view, parts, friendButtonFor);
  const roster = { panel, view, state, parts };
  const invitable = inviteAll(roster);
  pending(roster);
  friendList(roster, invitable);
  body.replaceChildren(...parts);
}
function updateButton({ button, text }: Panel, next: FriendsPanelState) {
  const online = next.view?.friends.filter((f) => f.online).length ?? 0,
    waiting =
      (next.view?.incoming.length ?? 0) + (next.view?.invites.length ?? 0);
  const caption = `${text.button}${online ? ` · ${online}` : ""}${waiting ? " ●" : ""}`;
  if (button.textContent !== caption) button.textContent = caption;
  button.dataset.online = String(online);
  button.dataset.waiting = String(waiting > 0);
}
export function createFriendsPanel(options: FriendsPanelOptions): FriendsPanel {
  const panel = friendsShell(options);
  const { button, dialog, banner, open } = panel;
  let state: FriendsPanelState = {
    signedIn: false,
    loading: false,
    notifications: "unsupported",
  };
  let rendered = "";
  const { friendButtonFor, advance, refreshHanded } = friendActions(
    panel,
    () => state,
  );
  return {
    button,
    dialog,
    banner,
    open,
    render(next) {
      state = next;
      advance();
      updateButton(panel, next);
      refreshHanded();
      renderBanner(panel, state);
      // The dialog's body is rebuilt only for a change it would show.
      const key = JSON.stringify([
        next.signedIn,
        next.view,
        next.error,
        next.roomCode,
        next.notifications,
      ]);
      if (key === rendered) return;
      rendered = key;
      renderFriends(panel, state, friendButtonFor);
    },
    friendButton: friendButtonFor,
  };
}
