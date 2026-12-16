import { createDialog } from "./dialog.js";
import { el, partClass } from "./dom.js";
import type {
  FriendsText,
  FriendsPart,
  FriendsPanelOptions,
  FriendsPanelCard,
  FriendsPanelState,
} from "./friends.js";
const DEFAULT_TEXT: FriendsText = {
  title: "FRIENDS",
  button: "FRIENDS",
  signedOut:
    "Sign in to add friends, see who is online and invite them to your room.",
  signIn: "SIGN IN",
  empty:
    "No friends yet. Add players from the leaderboard, a match or the room you are in.",
  loading: "Loading…",
  online: "ONLINE",
  offline: "OFFLINE",
  inRoom: "IN ROOM {code}",
  requests: "REQUESTS",
  sent: "SENT",
  invites: "INVITES",
  invited: "{name} invited you to room {code}",
  inviteAll: "INVITE EVERYONE ONLINE",
  notificationsOn: "🔔 INVITE ALERTS ON",
  notificationsOff: "🔕 INVITE ALERTS OFF",
  notificationsDenied: "🔕 ALERTS BLOCKED BY BROWSER",
  add: "+ ADD FRIEND",
  accept: "ACCEPT",
  decline: "DECLINE",
  cancel: "CANCEL",
  friends: "✓ FRIENDS",
  remove: "REMOVE",
  invite: "INVITE",
  join: "JOIN",
  you: "YOU",
};
const FRIENDS_CLASSES: Record<FriendsPart, string> = {
  button: "fui-button",
  body: "fui-friends",
  note: "fui-friends-note",
  error: "fui-friends-error",
  section: "fui-friends-section",
  heading: "fui-friends-heading",
  list: "fui-friends-list",
  row: "fui-friends-row",
  info: "fui-friends-info",
  name: "fui-friends-name",
  status: "fui-friends-status",
  actions: "fui-friends-actions",
  action: "fui-button fui-friends-action",
  primary: "fui-button fui-button-primary fui-friends-action",
  friend: "fui-button fui-friends-add",
  banner: "fui-friends-banner",
  bannerText: "fui-friends-banner-text",
};

type Panel = ReturnType<typeof friendsShell>;
type View = NonNullable<FriendsPanelState["view"]>;
export function friendsShell(options: FriendsPanelOptions) {
  const doc = options.document ?? document,
    on = options.on,
    text: FriendsText = { ...DEFAULT_TEXT, ...options.text };
  const c = (part: FriendsPart) =>
    partClass(FRIENDS_CLASSES, options.classes, part);
  const node = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    content = "",
    className = "",
  ) => el(tag, content, className, doc);
  const action = (label: string, part: FriendsPart, run: () => void) => {
    const result = node("button", label, c(part));
    result.type = "button";
    result.onclick = run;
    return result;
  };
  const button = node("button", text.button, c("button"));
  button.type = "button";
  const shell = createDialog({
    title: text.title,
    ...(options.dialogClasses ? { classes: options.dialogClasses } : {}),
    document: doc,
  });
  const { dialog, body } = shell;
  body.classList.add(...c("body").split(" ").filter(Boolean));
  const banner = node("aside", "", c("banner"));
  banner.hidden = true;
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  const open = () => {
    on.refresh();
    if (!dialog.open) dialog.showModal();
  };
  button.onclick = open;
  const head = (card: FriendsPanelCard): HTMLElement | undefined =>
    options.avatar && card.avatarId ? options.avatar(card.avatarId) : undefined;
  const row = (
    card: FriendsPanelCard,
    status: string,
    actions: readonly HTMLElement[],
  ): HTMLElement => {
    const entry = node("li", "", c("row")),
      info = node("div", "", c("info")),
      name = node("strong", card.name, c("name")),
      state = node("small", status, c("status")),
      buttons = node("span", "", c("actions"));
    info.append(name, state);
    buttons.append(...actions);
    const avatar = head(card);
    if (avatar) entry.append(avatar);
    entry.append(info, buttons);
    return entry;
  };
  const section = (heading: string, rows: readonly HTMLElement[]) => {
    const root = node("section", "", c("section")),
      list = node("ul", "", c("list"));
    if (heading) root.append(node("h3", heading, c("heading")));
    list.append(...rows);
    root.append(list);
    return root;
  };
  return {
    node,
    on,
    text,
    c,
    action,
    button,
    dialog,
    body,
    banner,
    open,
    row,
    section,
  };
}
export function renderBanner(
  { banner, on, text, node, c, action }: Panel,
  state: FriendsPanelState,
) {
  const invite = state.view?.invites.find(
    (candidate) => candidate.code !== state.roomCode,
  );
  if (!invite) {
    if (!banner.hidden) banner.hidden = true;
    banner.replaceChildren();
    return;
  }
  const key = `${invite.id}:${invite.at}`;
  if (banner.dataset.invite === key && !banner.hidden) return;
  banner.dataset.invite = key;
  banner.replaceChildren(
    node(
      "span",
      text.invited
        .replace("{name}", invite.from.name)
        .replace("{code}", invite.code),
      c("bannerText"),
    ),
    action(text.join, "primary", () => on.join(invite.code, invite.gameId)),
    action("✕", "action", () => on.dismiss(invite.id)),
  );
  banner.hidden = false;
}
export function notifications(
  { action, on, text }: Panel,
  state: FriendsPanelState,
  parts: Node[],
) {
  if (state.notifications !== "unsupported") {
    const enabled = state.notifications === "on";
    const toggle = action(
      state.notifications === "denied"
        ? text.notificationsDenied
        : enabled
          ? text.notificationsOn
          : text.notificationsOff,
      "action",
      () => on.notifications(!enabled),
    );
    toggle.disabled = state.notifications === "denied";
    toggle.setAttribute("aria-pressed", String(enabled));
    parts.push(toggle);
  }
}
export function connectForm(
  { node, text, on, c, action }: Panel,
  view: View,
  parts: Node[],
) {
  const connect = node("form", "", c("actions"));
  const publicId = node("input");
  publicId.placeholder = "Friend's player ID";
  publicId.setAttribute("aria-label", "Friend's player ID");
  publicId.maxLength = 20;
  publicId.required = true;
  publicId.pattern = "[0-9a-f]{20}";
  const add = action(text.add, "action", () => {});
  add.type = "submit";
  connect.onsubmit = (event) => {
    event.preventDefault();
    const id = publicId.value.trim();
    if (/^[0-9a-f]{20}$/.test(id)) on.add(id);
  };
  connect.append(publicId, add);
  parts.push(
    node("p", `Your player ID: ${view.me.publicId}`, c("note")),
    connect,
  );
}
