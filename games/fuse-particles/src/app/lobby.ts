import type { Frame, RoomCommand } from "fuse-netcode";
import {
  button,
  createPendingSettings,
  createPicker,
  createRoomLayout,
  createRoster,
  createSharedTvOption,
  elementsFor,
  requestedRoomSlot,
  type RoomFriends,
  type RoomLayoutOptions,
} from "fuse-ui";
import {
  CAPACITY,
  type FuseParticlesSettings,
  type FuseParticlesView,
} from "../game/index.js";
import { createBattle, MAPS, type BattleState } from "../game/simulation.js";

type Player = FuseParticlesView["players"][number];

interface LobbyOptions {
  element: HTMLElement;
  mainMenuHref: string;
  background?: RoomLayoutOptions["background"];
  status: HTMLElement;
  settings: FuseParticlesSettings;
  teamColors: readonly string[];
  preview: { element: HTMLElement; render(battle: BattleState): void };
  command(command: RoomCommand<FuseParticlesSettings>): boolean;
  now(): number;
  online?: {
    display: boolean;
    join: HTMLFormElement;
    invite: HTMLElement;
    friends?: RoomFriends;
    playerName(): string | undefined;
    openTv(): void;
    rememberTv(enabled: boolean): void;
  };
}

// Bot commands may synchronously replace the roster between slot checks.
function prepareSolo(
  count: number,
  roster: () => readonly Player[],
  command: LobbyOptions["command"],
) {
  // Queue roster changes before Start so the logged match matches the preview.
  for (const { id, bot, slot } of roster()) {
    if (bot && slot > count && !command({ type: "bot", action: "remove", id }))
      return false;
  }
  for (let slot = 1; slot <= count; slot++) {
    if (
      !roster().some((seat) => seat.slot === slot) &&
      !command({ type: "bot", action: "add", slot })
    )
      return false;
  }
  return true;
}

function updateRoster(
  roster: ReturnType<typeof createRoster>,
  frame: Frame<FuseParticlesView>,
  canConfigure: boolean,
  options: LobbyOptions,
) {
  const { teamColors, command } = options;
  const doc = options.element.ownerDocument;
  const players = frame.players;
  roster.update(
    players.map((seat) => ({
      ...seat,
      status: seat.bot ? "AI" : seat.connected ? "READY" : "AWAY",
      color: teamColors[seat.slot],
      host: seat.id === frame.managerId,
    })),
  );
  for (const [id, row] of roster.entries()) {
    let remove = row.querySelector<HTMLButtonElement>(".fp-remove");
    const removable =
      canConfigure && players.some((seat) => seat.id === id && seat.bot);
    if (removable && !remove) {
      remove = button("Remove AI", "fui-button fp-remove", doc);
      remove.onclick = () => command({ type: "bot", action: "remove", id });
      row.append(remove);
    }
    if (remove) remove.hidden = !removable;
  }
}

function createSeatInvite(element: HTMLElement, display: boolean) {
  const doc = element.ownerDocument;
  let invited = display;
  return function invite(
    ownSeat: Player | undefined,
    joinForm: HTMLFormElement,
  ) {
    if (ownSeat) invited = true;
    else if (!invited && !joinForm.hidden) {
      const join = element.querySelector<HTMLButtonElement>(
        ".fui-room-open-slot:not(.fui-slot-occupied) .fui-slot-join:not([hidden]):not(:disabled)",
      );
      if (join && !doc.querySelector("dialog[open]")) {
        invited = true;
        join.click();
      }
    }
  };
}

function updateStart(
  usable: readonly Player[],
  solo: boolean,
  canConfigure: boolean,
  starting: boolean,
  start: HTMLButtonElement,
  lobbyNote: HTMLElement,
) {
  start.hidden = !canConfigure;
  start.disabled =
    starting ||
    !usable.some((seat) => !seat.bot) ||
    (!solo && usable.length < 2);
  lobbyNote.hidden = solo || !canConfigure || usable.length >= 2;
}

function createConfiguration(
  options: LobbyOptions,
  pendingSettings: ReturnType<
    typeof createPendingSettings<FuseParticlesSettings>
  >,
  readSettings: () => FuseParticlesSettings,
  readyPlayers: () => readonly Player[],
) {
  const { element, online, preview, command, teamColors } = options;
  const doc = element.ownerDocument;
  const el = elementsFor(doc);
  const solo = !online;
  let mapKey = "";
  const soloSetup = el("div", "", "fp-solo-setup");
  const cores = el("ul", "", "fp-solo-cores");
  cores.setAttribute("aria-label", "Core colors");
  const coreLabels = teamColors.map((color, slot) => {
    const label = el("li", slot === 0 ? "You" : `AI ${slot}`);
    label.style.setProperty("--fp-core-color", color);
    cores.append(label);
    return label;
  });
  const opponents = createPicker({
    legend: "AI opponents",
    choices: ["1", "2", "3"].map((id) => ({ id, label: id })),
    selected: "1",
    classes: { option: "fui-button" },
    onPick: () => renderPreview(),
    document: doc,
  });
  soloSetup.append(opponents.element);

  const roster = createRoster({
    emptyText: "Nobody has joined yet",
    document: doc,
  });
  const sendSettings = (patch: Partial<FuseParticlesSettings>) => {
    const accepted = command({
      type: "settings",
      settings: pendingSettings.with(readSettings(), patch),
    });
    if (accepted) {
      pendingSettings.sent(patch);
      renderPreview();
    }
    return accepted;
  };
  const sharedTv =
    online &&
    createSharedTvOption({
      document: doc,
      now: options.now,
      onChange: (display) => {
        const accepted = sendSettings({ display });
        if (accepted) online.rememberTv(display);
        return accepted;
      },
      onOpenScreen: online.openTv,
    });
  const mapLabel = el("label", "", "fp-map-label");
  const mapChoice = el("select", "", "fp-map-choice");
  const mapOptions = new Map(
    MAPS.map((map) => {
      const option = el("option", map[0]!.toUpperCase() + map.slice(1));
      option.value = map;
      mapChoice.append(option);
      return [map, option] as const;
    }),
  );
  mapChoice.disabled = true;
  mapLabel.append(el("span", "Map"), mapChoice);
  mapChoice.onchange = () => {
    const map = MAPS.find((id) => id === mapChoice.value);
    if (map && !sendSettings({ map })) renderPreview();
  };
  const regenerate = button("New map", "fui-button", doc);
  regenerate.hidden = true;
  regenerate.onclick = () => {
    const { seed } = pendingSettings.with(readSettings(), {});
    sendSettings({ seed: (seed + 1) >>> 0 });
  };
  const mapTools = el("div", "", "fp-map-tools");
  mapTools.append(mapLabel, regenerate);
  const mapPanel = el("section", "", "fp-map-panel");
  if (solo) {
    soloSetup.append(mapTools);
    mapPanel.append(preview.element, cores);
  } else mapPanel.append(mapTools, preview.element);
  const lobbyNote = el(
    "p",
    "Add AI or invite a friend to start.",
    "fui-lobby-note",
  );
  lobbyNote.hidden = true;

  function renderPreview() {
    const { map, seed } = pendingSettings.with(readSettings(), {});
    const count = solo
      ? Number(opponents.selected()) + 1
      : Math.max(2, readyPlayers().length);
    const key = `${map}:${seed}:${count}`;
    if (mapChoice.value !== map) mapOptions.get(map)!.selected = true;
    if (key === mapKey) return;
    mapKey = key;
    coreLabels.forEach((label, index) => (label.hidden = index >= count));
    preview.render(
      createBattle(
        seed,
        map,
        Array.from({ length: count }, (_, slot) => solo && slot > 0),
      ),
    );
  }

  return {
    roster,
    sharedTv,
    mapChoice,
    mapPanel,
    lobbyNote,
    regenerate,
    opponents,
    soloSetup,
    renderPreview,
  };
}

function bindStart(
  start: HTMLButtonElement,
  solo: boolean,
  opponents: ReturnType<typeof createConfiguration>["opponents"],
  players: () => readonly Player[],
  command: LobbyOptions["command"],
  onStart: (pending: boolean) => void,
) {
  start.onclick = () => {
    if (start.disabled || start.hidden) return;
    if (!solo) {
      command({ type: "action", action: "start" });
      return;
    }
    const count = Number(opponents.selected());
    if (!prepareSolo(count, players, command)) return;
    const starting = command({ type: "action", action: "start" });
    onStart(starting);
    start.disabled = starting;
  };
}
export function createFuseParticlesLobby(options: LobbyOptions) {
  const { element, online, command, teamColors } = options;
  const doc = element.ownerDocument;

  const solo = !online;
  const display = online?.display === true;
  const pendingSettings = createPendingSettings<FuseParticlesSettings>(
    options.now,
  );
  let settings = options.settings;
  let players: readonly Player[] = [];
  let ownSeat: Player | undefined;
  const invite = createSeatInvite(element, display);
  let starting = false;
  const readyPlayers = () =>
    players.filter((seat) => seat.connected || seat.bot);

  const addBot = button("Add AI", "fuseParticles-add-bot", doc);
  addBot.hidden = true;
  addBot.onclick = () =>
    command({ type: "bot", action: "add", slot: requestedRoomSlot(addBot) });
  const start = button(
    "Start match",
    "fui-button-primary fuseParticles-start",
    doc,
  );
  start.hidden = !solo;
  start.disabled = true;

  const {
    roster,
    sharedTv,
    mapChoice,
    mapPanel,
    lobbyNote,
    regenerate,
    opponents,
    soloSetup,
    renderPreview,
  } = createConfiguration(
    options,
    pendingSettings,
    () => settings,
    readyPlayers,
  );
  bindStart(
    start,
    solo,
    opponents,
    () => players,
    command,
    (pending) => {
      starting = pending;
    },
  );

  element.classList.toggle("fp-lobby--solo", solo);
  const layout = createRoomLayout({
    element,
    ...(online && {
      addAI: addBot,
      invite: online.invite,
      join: online.join,
      ownSlot: () => ownSeat?.slot,
      onMove: (slot: number) => {
        if (ownSeat) command({ type: "join", name: ownSeat.name, slot });
      },
      playerName: online.playerName,
      friends: online.friends,
      extras: sharedTv ? [sharedTv.element] : [],
    }),
    roster,
    soloControls: solo ? soloSetup : undefined,
    capacity: solo ? 0 : CAPACITY,
    primaryAction: start,
    heading: solo ? "Solo match" : "Room",
    compact: solo,
    layout: "configuration",
    configuration: [mapPanel, lobbyNote],
    actionsInHeader: true,
    settingsTrigger: false,
    mainMenuHref: options.mainMenuHref,
    background: options.background,
    slotColor: (slot) => teamColors[slot]!,
    status: options.status,
  });

  return {
    dispose: layout.dispose,
    update(
      frame: Frame<FuseParticlesView>,
      roomSettings: FuseParticlesSettings,
      me: string,
      isHost: boolean,
    ) {
      const inLobby = frame.phase === "lobby";
      element.hidden = !inLobby;
      layout.setActive(inLobby);
      settings = roomSettings;
      const canConfigure = isHost && !display;
      if (inLobby && canConfigure) pendingSettings.answered(settings);
      else pendingSettings.clear();
      players = frame.players;
      ownSeat = players.find((seat) => seat.id === me);
      if (online) online.join.hidden = !inLobby || display || Boolean(ownSeat);
      if (!inLobby) {
        starting = false;
        return;
      }
      if (online) {
        addBot.hidden = !canConfigure || players.length >= CAPACITY;
        updateRoster(roster, frame, canConfigure, options);
        invite(ownSeat, online.join);
        sharedTv?.update(settings.display, canConfigure);
      }
      updateStart(
        readyPlayers(),
        solo,
        canConfigure,
        starting,
        start,
        lobbyNote,
      );
      mapChoice.disabled = !canConfigure;
      regenerate.hidden = !canConfigure;
      renderPreview();
    },
  };
}
