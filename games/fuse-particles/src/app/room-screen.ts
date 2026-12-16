import {
  requestedRoomSlot,
  createGameMenu,
  createInviteCard,
  createNameEntry,
  createNotice,
  createResultsScreen,
  el,
} from "fuse-ui";
import { setPhoneGamePlaying } from "fuse-ui/embedded";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { createArena, TEAM_COLORS } from "./arena.js";
import { createCommands } from "./commands.js";
import { createFuseParticlesLobby } from "./lobby.js";
import { seatName, type FuseParticlesSettings } from "../game/index.js";
import type { FuseParticlesRuntime } from "./runtime.js";
import {
  endpoints,
  social,
  store,
  names,
  app,
  query,
  header,
  GOAL,
  CONTROLS,
  TOUCH_CONTROLS,
} from "./page.js";
import QRCode from "qrcode";

export type RoomScreen = ReturnType<typeof mountRoom>;
export function mountRoom(
  code: string,
  solo: boolean,
  display: boolean,
  settings: FuseParticlesSettings,
  runtime: () => FuseParticlesRuntime,
) {
  const leave = () => {
    setPhoneGamePlaying(document, false);
    runtime().stop();
    location.href = endpoints.appUrl();
  };
  const status = createNotice({ className: "fuseParticles-room-status" });
  const live = createNotice({ className: "fuseParticles-status" });
  const menu = createGameMenu({
    controls: CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
    onLobby: () => runtime().command({ type: "action", action: "lobby" }),
    onLeave: leave,
  });
  const lobby = el("section", "", "fuseParticles-lobby");
  const nameEntry = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    onSubmit: (name) => {
      store.setItem(names.name, name);
      runtime().command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
    buttonText: "Join",
  });
  const invite = solo
    ? undefined
    : createInviteCard({
        code,
        link: endpoints.appUrl(`?room=${code}`),
        qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
      });
  const mapPreview = createArena();
  const main = el("main", "", "fuseParticles-room");
  if (!solo) main.append(nameEntry.form);
  main.append(lobby);
  nameEntry.form.hidden = display;
  const lobbyUi = createFuseParticlesLobby({
    element: lobby,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    mainMenuHref: endpoints.appUrl(query.has("mute") ? "?mute" : ""),
    status: status.element,
    settings,
    teamColors: TEAM_COLORS,
    preview: {
      element: mapPreview.element,
      render: (battle) => mapPreview.render(battle, []),
    },
    command: (command) => runtime().command(command),
    now: () => performance.now(),
    ...(invite && {
      online: {
        display,
        join: nameEntry.form,
        invite: invite.element,
        playerName: () => social.playerName(undefined) ?? undefined,
        friends: social.friends,
        openTv: () =>
          window.open(
            endpoints.appUrl(`?room=${code}&display=1`),
            "_blank",
            "noopener",
          ),
        rememberTv: (enabled) =>
          store.setItem(names.shared, enabled ? "1" : "0"),
      },
    }),
  });
  const battleSection = el("section", "", "fp-match");
  const arena = createArena({ fill: true });
  const commands = createCommands((action) => runtime().play(action), arena);
  battleSection.append(arena.element, commands.element);
  arena.setCommandPanel(commands.element);
  const results = createResultsScreen({
    document,
    onBack: leave,
    backText: "Leave",
    onAction: (id) =>
      runtime().command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  main.append(battleSection, results.element);
  battleSection.hidden = true;
  app.replaceChildren(header([live.element, menu.element]), main);
  return {
    main,
    menu,
    lobbyUi,
    battleSection,
    arena,
    commands,
    results,
    status,
    live,
  };
}

export function bindKeys(
  { menu, commands }: RoomScreen,
  display: boolean,
  isRunning: () => boolean,
) {
  document.addEventListener("keydown", (event) => {
    if (
      !isRunning() ||
      display ||
      playtestInputBlocked(document) ||
      document.querySelector("dialog[open]") ||
      menu.isOpen() ||
      event.repeat ||
      (event.target instanceof HTMLElement &&
        event.target.closest("input,select,textarea,[contenteditable]"))
    )
      return;
    if (commands.key(event.key.toLowerCase())) event.preventDefault();
  });
}
