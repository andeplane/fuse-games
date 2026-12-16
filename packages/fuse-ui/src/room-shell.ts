import { createBackLink, createPageHeader } from "./back.js";
import { labelSettingsAction } from "./settings-actions.js";
import { button, el } from "./dom.js";
import { createDialog } from "./dialog.js";
import type { RoomLayoutOptions } from "./room-layout.js";
import type { RoomAdmission } from "./room-admission.js";
function decorateInvitation(root: HTMLElement, options: RoomLayoutOptions) {
  const invite =
    options.invite ??
    root.querySelector<HTMLElement>(".fui-invite") ??
    undefined;
  if (invite) {
    invite.classList.add("fui-invite");
    invite.querySelector("img")?.classList.add("fui-invite-qr");
    invite.querySelector("strong")?.classList.add("fui-room-code");
    invite.querySelector("p")?.classList.add("fui-invite-caption");
  }
  return invite;
}
function installInvitation(
  options: RoomLayoutOptions,
  {
    compact,
    left,
    invite,
    doc,
  }: {
    compact: boolean;
    left: HTMLElement;
    invite: HTMLElement | undefined;
    doc: Document;
  },
) {
  // Solo keeps invitation-only content detached even when its configuration needs a left seat column.
  const invitationContent = compact ? doc.createDocumentFragment() : left;
  if (invite) invitationContent.append(invite);
  if (invite && options.friends) {
    const friends = options.friends,
      inviteFriends = button("INVITE FRIENDS", "fui-room-invite-friends", doc);
    inviteFriends.onclick = () => friends.open();
    // The last way to bring somebody in, under the code and Copy link.
    invite.append(inviteFriends);
  }
  if (options.friends && "befriend" in options.roster)
    options.roster.befriend(options.friends);
  if (!invite && !compact)
    left.append(
      el("h2", "Your room", "", doc),
      el("p", "Play together on this device.", "", doc),
    );
  invitationContent.append(...(options.extras ?? []));
}
function createRoomSettings(
  options: RoomLayoutOptions,
  doc: Document,
  compact: boolean,
) {
  // In single player the fixed-rules dialog would only tell the player to invite friends.
  const offerSettings =
    options.settingsTrigger !== false &&
    (!compact ||
      Boolean(
        options.settings?.length ||
        options.onSettings ||
        options.settingsTrigger,
      ));
  const settingsTitle = compact ? "Match settings" : "Room settings";
  const settings = createDialog({ title: settingsTitle, document: doc });
  settings.dialog.classList.add("fui-menu-dialog");
  const configure =
    options.settingsTrigger ||
    button("Room settings", "fui-room-settings", doc);
  labelSettingsAction(configure, compact ? "match" : "room");
  configure.classList.add("fui-room-configure");
  configure.onclick =
    options.onSettings ?? (() => settings.show({ title: settingsTitle }));
  if (options.settings?.length) {
    settings.body.append(...options.settings);
  } else
    settings.body.append(
      el(
        "p",
        "This game uses fixed match rules. Invite your friends, take a slot and start when everyone is ready.",
        "",
        doc,
      ),
    );
  return { settings, offerSettings, configure };
}
function headerActions(
  options: RoomLayoutOptions,
  {
    doc,
    left,
    inHeader,
    compact,
  }: { doc: Document; left: HTMLElement; inHeader: boolean; compact: boolean },
) {
  const { settings, offerSettings, configure } = createRoomSettings(
    options,
    doc,
    compact,
  );
  const primary = options.primaryAction
    ? el("div", "", "fui-room-primary-action", doc)
    : undefined;
  primary?.append(options.primaryAction!);
  if (!inHeader) {
    if (primary) left.append(primary);
    if (offerSettings) left.append(configure);
  }
  // The way out is Back, top left, as on every other page: not a button among the room's own.
  const location = doc.defaultView?.location;
  const mainMenu =
    options.mainMenuAction ??
    createBackLink({
      href:
        options.mainMenuHref ??
        `${location?.pathname ?? "./"}${new URLSearchParams(location?.search).has("mute") ? "?mute" : ""}`,
      document: doc,
    });
  mainMenu.classList.add("fui-back", "fui-room-main-menu");
  // In the header the order is a dialog bar's: a game's own actions, Settings, and the main action last.
  const head = createPageHeader({
    back: mainMenu,
    ...(options.heading || compact
      ? { title: options.heading ?? "Your room" }
      : {}),
    ...(inHeader
      ? {
          actions: [
            ...(options.headerActions ?? []),
            ...(offerSettings ? [configure] : []),
            ...(primary ? [primary] : []),
          ],
        }
      : {}),
    document: doc,
  });
  head.element.classList.add("fui-room-head");
  return { settings, configure, head };
}
export function createRoomShell(options: RoomLayoutOptions) {
  const root = options.element,
    doc = root.ownerDocument;
  const invite = decorateInvitation(root, options);
  const roster =
    "element" in options.roster ? options.roster.element : options.roster;
  roster.classList.add("fui-roster");
  if ("empty" in options.roster)
    options.roster.empty?.classList.add("fui-roster-empty");
  const left = el("aside", "", "fui-room-invitation", doc);
  const right = el("section", "", "fui-room-players", doc);
  const modes = el("div", "", "fui-room-modes", doc);
  modes.setAttribute("role", "group");
  modes.setAttribute("aria-label", "Match size");
  modes.append(...(options.modes ?? []));
  modes.hidden = !options.modes?.length;
  const actions = el("div", "", "fui-room-actions", doc);
  const joinActions = el("div", "", "fui-room-join", doc);
  const slots = el("div", "", "fui-room-open-slots", doc);
  const heading = el("h2", options.title ?? "Players", "", doc);
  const count = el("span", "", "fui-room-count", doc);
  heading.append(count);
  const compact = options.compact === true,
    inHeader =
      compact ||
      options.actionsInHeader === true ||
      Boolean(options.headerActions?.length);
  installInvitation(options, { left, invite, compact, doc });
  const { settings, configure, head } = headerActions(options, {
    doc,
    left,
    inHeader,
    compact,
  });
  return {
    root,
    doc,
    options,
    roster,
    left,
    right,
    modes,
    actions,
    joinActions,
    slots,
    heading,
    count,
    compact,
    inHeader,
    settings,
    configure,
    head,
  };
}
export type RoomShell = ReturnType<typeof createRoomShell>;
export function mountRoomShell(
  shell: RoomShell,
  { admissionDialog, parking }: RoomAdmission,
) {
  const {
    root,
    doc,
    options,
    roster,
    left,
    right,
    modes,
    actions,
    joinActions,
    slots,
    heading,
    compact,
    inHeader,
    settings,
    head,
  } = shell;
  actions.append(
    ...(options.actions ?? []).filter((node) => node !== options.primaryAction),
  );
  // Who is here and where to join come first, in every game: a game's own choices (modes, maps, songs) follow.
  const configuration = options.layout === "configuration";
  const choices = options.configuration?.length
    ? el("div", "", "fui-room-configuration-content", doc)
    : undefined;
  choices?.append(...(options.configuration ?? []));
  if (configuration) {
    const seats = el("section", "", "fui-room-seats", doc);
    if (compact && options.soloControls) seats.append(options.soloControls);
    else seats.append(heading, roster, slots, joinActions);
    left.append(seats);
    right.append(...(choices ? [choices] : []), modes, actions);
  } else
    right.append(
      heading,
      roster,
      slots,
      joinActions,
      ...(choices ? [choices] : []),
      modes,
      actions,
    );
  root.classList.add("fui-room-layout");
  root.classList.toggle("fui-room-configuration", configuration);
  root.classList.toggle("fui-room-solo", compact);
  root.classList.toggle("fui-room-compact", compact && !configuration);
  root.classList.toggle(
    "fui-room-every-seat",
    compact && (options.compactShowsEverySeat ?? !!options.slotLabel),
  );
  root.classList.toggle("fui-room-actions-top", inHeader);
  const foot = el("div", "", "fui-room-status", doc);
  if (options.status) foot.append(options.status);
  root.replaceChildren(
    head.element,
    ...(compact && !configuration ? [] : [left]),
    right,
    ...(options.status ? [foot] : []),
    ...(options.settingsTrigger === false ? [] : [settings.dialog]),
    admissionDialog.dialog,
    parking,
  );
  joinActions.hidden = true;
}
