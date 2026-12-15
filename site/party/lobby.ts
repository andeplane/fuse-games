import QRCode from "qrcode";
import {
  defaultPick,
  partyGame,
  partyGames,
  validPartyConfig,
  validPick,
  type PartyCommand,
  type PartyConfig,
  type PartyGame,
  type PartyPick,
  type PartySnapshot,
} from "fuse-network-protocol";
import {
  PORTAL_GAMES,
  button,
  createBackButton,
  createDialog,
  createInviteCard,
  createRoomLayout,
  createRoster,
  createSharedTvOption,
  elementsFor,
} from "fuse-ui";
import { safeStorage, type SafeStorage } from "fuse-ui/safe-storage";

export function partyColor(slot: number): string {
  return (
    ["#16e7ff", "#ff72b3", "#b6ff4d", "#ffe46b", "#be9bff"][slot] ?? "#eefaff"
  );
}

interface LobbyDevice {
  href: string;
  openDisplay(url: string): void;
  qr(link: string): Promise<string>;
  storage: SafeStorage;
}

function browserDevice(view: Window): LobbyDevice {
  return {
    href: view.location.href,
    openDisplay: (url) => view.open(url, "_blank", "noopener,noreferrer"),
    qr: (link) => QRCode.toDataURL(link, { width: 320, margin: 2 }),
    storage: safeStorage(() => view.localStorage),
  };
}

interface SavedCup {
  name: string;
  config: PartyConfig;
}

const storageKey = "fuse.party.cups.v1";
const maxSaved = 12;

function savedCups(storage: SafeStorage): SavedCup[] {
  const raw = storage.getItem(storageKey);
  if (!raw || raw.length > 32_768) return [];
  try {
    const cups: unknown = JSON.parse(raw);
    if (!Array.isArray(cups)) return [];
    return cups
      .slice(0, maxSaved)
      .filter(
        (cup): cup is SavedCup =>
          !!cup &&
          Object.keys(cup).length === 2 &&
          typeof cup.name === "string" &&
          !!cup.name.trim() &&
          cup.name.length <= 32 &&
          [2, 3, 4, 5].some((count) => validPartyConfig(cup.config, count)),
      );
  } catch {
    return [];
  }
}

const plural = (unit: string, n: number) =>
  n === 1 ? unit : unit === "match" ? "matches" : unit + "s";

export function partyDuration(
  pick: Pick<PartyPick, "rounds" | "minutes">,
  game: PartyGame,
) {
  return pick.minutes
    ? `${pick.minutes} min`
    : `${pick.rounds} ${plural(game.unit, pick.rounds)}`;
}

function sameConfig(a: PartyConfig, b: PartyConfig) {
  return (
    a.shared === b.shared &&
    a.homePicks === b.homePicks &&
    a.trailingPicks === b.trailingPicks &&
    a.picks.length === b.picks.length &&
    a.picks.every((p, i) => {
      const q = b.picks[i]!;
      return (
        p.gameId === q.gameId &&
        p.rounds === q.rounds &&
        p.minutes === q.minutes &&
        p.preset === q.preset
      );
    })
  );
}

export function createPartyLobby(
  root: HTMLElement,
  send: (command: PartyCommand) => void,
  device: LobbyDevice = browserDevice(root.ownerDocument.defaultView!),
) {
  const doc = root.ownerDocument,
    el = elementsFor(doc);
  const shell = el("section", "", "party-lobby");
  const roster = createRoster({ document: doc });
  const dialog = createDialog({ title: "Cup settings", document: doc });
  dialog.dialog.classList.add("fui-menu-dialog", "party-editor");
  const primary = button("Start Cup", "fui-button-primary", doc);
  const heading = el("div", "", "party-lineup-heading");
  const title = el("h2");
  const order = el("p", "", "party-order");
  const board = el("div", "", "party-grid");
  const status = el("p", "", "party-status");
  status.setAttribute("role", "status");
  const control = (label: string, run: () => void, cls = "") => {
    const item = button(label, cls, doc);
    item.onclick = run;
    return item;
  };
  const undo = control("Undo", undoEdit);
  undo.title = "Undo last change (Ctrl or ⌘ + Z)";
  const menu = control("Saved Cups", showSaves);
  heading.append(title, menu, undo);
  let state: PartySnapshot;
  let layout: ReturnType<typeof createRoomLayout> | undefined;
  let gridKey = "";
  let undoing: PartyConfig | undefined;
  const history: PartyConfig[] = [];
  const saveHistory: SavedCup[][] = [];
  const host = () => !state.display && state.selfId === state.hostId;
  const count = () => Math.max(2, state.players.length);
  const tv = createSharedTvOption({
    document: doc,
    onChange: (shared) => change({ ...state.config, shared }),
    onOpenScreen: () => device.openDisplay(joinLink(true)),
  });

  function joinLink(display: boolean) {
    const here = new URL(device.href);
    const url = new URL(
      here.pathname.endsWith("/party") ? "./party/" : "./",
      here,
    );
    url.searchParams.set("room", state.code);
    if (display) url.searchParams.set("display", "1");
    if (here.searchParams.has("mute")) url.searchParams.set("mute", "");
    return url.href;
  }

  function mount() {
    const invite = createInviteCard({
      code: state.code,
      link: joinLink(false),
      document: doc,
      qr: device.qr,
    });
    layout = createRoomLayout({
      element: shell,
      heading: state.display ? "Cup TV" : "Cup room",
      roster,
      capacity: 5,
      slotColor: partyColor,
      layout: "configuration",
      invite: invite.element,
      extras: [tv.element],
      primaryAction: primary,
      actionsInHeader: true,
      mainMenuAction: createBackButton({
        document: doc,
        onBack: () => send({ type: "leave" }),
      }),
      configuration: [heading, order, status, board],
      onSettings: showSettings,
      autoSeat: false,
    });
    shell.append(dialog.dialog);
    root.replaceChildren(shell);
  }

  function change(config: PartyConfig, clearHomes = false) {
    if (!host() || !validPartyConfig(config, count())) return false;
    if (dialog.dialog.open) dialog.dialog.close();
    if (
      !sameConfig(config, state.config) ||
      (clearHomes && state.players.some((p) => p.home))
    )
      send({
        type: "config",
        config,
        revision: state.revision,
        ...(clearHomes ? { clearHomes: true } : {}),
      });
    return true;
  }

  function undoEdit() {
    const previous = history.at(-1);
    if (!previous || !host()) return;
    undoing = previous;
    change(previous);
  }
  function onKey(event: KeyboardEvent) {
    if (
      !shell.isConnected ||
      !host() ||
      event.defaultPrevented ||
      event.shiftKey ||
      !(event.ctrlKey || event.metaKey) ||
      event.key.toLowerCase() !== "z" ||
      doc.activeElement?.matches("input,textarea,[contenteditable]")
    )
      return;
    if (dialog.dialog.open && dialog.body.querySelector(".party-saves")) {
      event.preventDefault();
      if (!event.repeat) undoSave();
      return;
    }
    if (doc.querySelector("dialog[open]")) return;
    event.preventDefault();
    if (!event.repeat) undoEdit();
  }
  doc.addEventListener("keydown", onKey);

  function open(
    title: string,
    content: HTMLElement[],
    action?: HTMLButtonElement,
    gameId?: string,
  ) {
    dialog.dialog.dataset.editing = gameId ?? "";
    dialog.actions.replaceChildren(...(action ? [action] : []));
    dialog.show({ title, content });
  }
  function field(text: string, input: HTMLElement) {
    const label = el("label", "", "party-field");
    label.append(el("span", text), input);
    return label;
  }
  function selector(
    options: readonly { id: string; label: string }[],
    current: string,
  ) {
    const select = el("select");
    for (const { id, label } of options) {
      const option = el("option", label);
      option.value = id;
      select.append(option);
      if (id === current) option.selected = true;
    }
    return select;
  }

  function showSettings() {
    const { config } = state;
    const participation = selector(
      [
        { id: "host", label: "Host picks all games" },
        { id: "home", label: "Everyone claims a home game" },
      ],
      config.homePicks ? "home" : "host",
    );
    const sequence = selector(
      [
        { id: "fixed", label: "Play in listed order" },
        { id: "trailing", label: "Last place chooses next" },
      ],
      config.trailingPicks ? "trailing" : "fixed",
    );
    const note = el("p");
    const apply = control("Apply", () => change(draft()), "fui-button-primary");
    const draft = () => ({
      ...config,
      homePicks: participation.value === "home",
      trailingPicks: sequence.value === "trailing",
    });
    const refresh = () => {
      const config = draft();
      apply.disabled = !validPartyConfig(config, count());
      note.textContent = apply.disabled
        ? "Add at least one game per player to enable home picks."
        : [
            config.homePicks
              ? "Pick a different home game each, then defend it."
              : "",
            config.trailingPicks ? "The opener is drawn at random." : "",
            host()
              ? "Everyone needs to ready up again after a change."
              : "Only the host can change Cup settings.",
          ]
            .filter(Boolean)
            .join(" ");
    };
    participation.onchange = sequence.onchange = refresh;
    participation.disabled = sequence.disabled = !host();
    refresh();
    open(
      "Cup settings",
      [
        field("Game picks", participation),
        field("Play order", sequence),
        note,
        el(
          "p",
          "Beat a rival for 2 points or tie for 1. Your place in each game earns Cup points the same way.",
        ),
      ],
      host() ? apply : undefined,
    );
  }

  function undoSave() {
    const previous = saveHistory.pop();
    if (!previous) return;
    device.storage.setItem(storageKey, JSON.stringify(previous));
    showSaves();
  }

  function showSaves() {
    const cups = savedCups(device.storage);
    const name = el("input");
    name.maxLength = 32;
    name.placeholder = "Friday Cup";
    const list = el("div", "", "party-saves");
    const note = el(
      "p",
      "Saved on this device. Saving the same name replaces that Cup. Loading a Cup clears home picks.",
    );
    note.setAttribute("role", "status");
    function write(next: SavedCup[]) {
      const data = JSON.stringify(next);
      device.storage.setItem(storageKey, data);
      if (device.storage.getItem(storageKey) !== data) {
        note.textContent = "Couldn’t save on this device.";
        return;
      }
      saveHistory.push(cups);
      if (saveHistory.length > maxSaved) saveHistory.shift();
      showSaves();
    }
    const save = control(
      "Save",
      () => {
        const title = name.value.trim();
        if (!title || !host() || !validPartyConfig(state.config, count()))
          return;
        // Keep the played rules, including home overrides, without the owners.
        const picks = state.config.picks.map(
          (pick) =>
            state.players.find((player) => player.home?.gameId === pick.gameId)
              ?.home ?? pick,
        );
        const next = [
          { name: title, config: { ...state.config, picks } },
          ...cups.filter((c) => c.name !== title),
        ];
        if (next.length > maxSaved) {
          note.textContent = "Delete a saved Cup to make room.";
          return;
        }
        write(next);
      },
      "fui-button-primary",
    );
    save.disabled = true;
    name.oninput = () => {
      save.disabled =
        !name.value.trim() || !validPartyConfig(state.config, count());
    };
    for (const cup of cups) {
      const row = el("div");
      const load = control(cup.name, () => change(cup.config, true));
      load.disabled = !validPartyConfig(cup.config, count());
      load.append(
        el(
          "small",
          load.disabled
            ? "Unavailable for this group"
            : cup.config.picks
                .map((p) => partyGame(p.gameId)!.name)
                .join(" · "),
        ),
      );
      const discard = control("Delete", () =>
        write(cups.filter((c) => c !== cup)),
      );
      discard.setAttribute("aria-label", `Delete ${cup.name}`);
      row.append(load, discard);
      list.append(row);
    }
    const restore = control("Undo saved changes", undoSave);
    restore.disabled = !saveHistory.length;
    open(
      "Saved Cups",
      [field("Save this Cup as", name), note, list, restore],
      save,
    );
  }

  function tile(game: PartyGame, pick: PartyPick, index?: number) {
    const portal = PORTAL_GAMES.find((p) => p.id === game.id);
    const card = button("", "party-tile", doc);
    card.dataset.game = game.id;
    card.style.setProperty(
      "--party-accent",
      portal?.accent ?? partyColor(index ?? 0),
    );
    const image = el("img");
    image.src = new URL(
      "../" + (portal?.screenshot ?? `gallery/${game.id}.jpg`),
      joinLink(false),
    ).href;
    image.alt = "";
    image.draggable = false;
    const stamp = el("span", partyDuration(pick, game), "party-length");
    card.append(image, stamp);
    if (index !== undefined && !state.config.trailingPicks)
      card.append(el("span", String(index + 1), "party-number"));
    card.append(
      el("strong", game.name),
      el("small", game.presets.find((p) => p.id === pick.preset)?.label),
    );
    return card;
  }

  function chooseGame(replace?: number) {
    const { config } = state;
    const pool = el("div", "", "party-grid");
    for (const game of partyGames) {
      if (
        !game.counts.includes(count()) ||
        config.picks.some((p) => p.gameId === game.id)
      )
        continue;
      const pick = defaultPick(game.id, count());
      const card = tile(game, pick);
      card.onclick = () => {
        const picks = [...config.picks];
        picks[replace ?? picks.length] = pick;
        change({ ...config, picks });
      };
      pool.append(card);
    }
    const hint = el(
      "p",
      `Showing games for ${count()} players.` +
        (partyGames.some((game) => !game.counts.includes(count()))
          ? " Fuseball and Fuse Volley need two or four players."
          : ""),
    );
    open(replace === undefined ? "Add a game" : "Swap game", [hint, pool]);
  }

  function editor(index: number) {
    const { config, players, selfId, display, lobbyGeneration } = state;
    const original = config.picks[index]!;
    const owner = players.find((p) => p.home?.gameId === original.gameId);
    const pick = owner?.home ?? original;
    const game = partyGame(pick.gameId)!;
    const claim =
      config.homePicks && !display && (!owner || owner.id === selfId);
    const content = [
      el("strong", game.goal),
      el("p", game.keys + "."),
      el("p", game.touch + "."),
    ];
    if (owner) content.push(el("p", `${owner.name} is defending this game.`));
    if (!claim && (!host() || owner)) {
      content.push(
        el(
          "p",
          `${partyDuration(pick, game)} · ${game.presets.find((p) => p.id === pick.preset)?.label}`,
        ),
      );
      if (host()) content.push(managePick(index));
      open(game.name, content, undefined, game.id);
      return;
    }
    const length = selector(
      [
        { id: "count", label: plural(game.unit, 2) },
        { id: "time", label: "minutes" },
      ],
      pick.minutes ? "time" : "count",
    );
    const counters = Array.from({ length: 30 }, (_, i) => ({
      id: String(i + 1),
      label: String(i + 1),
    }));
    const units = selector(
      counters.filter(({ id }) =>
        validPick({ ...pick, rounds: Number(id) }, count()),
      ),
      String(pick.rounds),
    );
    const minutes = selector(counters, String(pick.minutes || 10));
    const formats = selector(game.presets, pick.preset);
    const row = el("div", "", "party-length-fields");
    if (game.timed) row.append(field("Play by", length));
    const roundField = field(plural(game.unit, 2), units);
    const minuteField = field("Minutes", minutes);
    row.append(roundField, minuteField);
    const tip = el("p");
    const update = () => {
      const timed = game.timed && length.value === "time";
      roundField.hidden = timed;
      minuteField.hidden = !timed;
      tip.textContent = timed
        ? "Finish the round in progress when time is up."
        : units.options.length < 30
          ? "Play in sets of three so everyone partners once."
          : "Every completed " + game.unit + " counts, including ties.";
    };
    length.onchange = update;
    update();
    content.push(row, tip, field("Rules", formats));
    const draft = (): PartyPick => ({
      ...pick,
      rounds: Number(units.value),
      minutes:
        game.timed && length.value === "time" ? Number(minutes.value) : 0,
      preset: formats.value,
    });
    const apply = () =>
      change({
        ...config,
        picks: config.picks.map((p, i) => (i === index ? draft() : p)),
      });
    const confirm = claim
      ? control(
          owner ? "Update pick" : "Claim",
          () => {
            const pick = draft();
            if (!validPick(pick, count())) return;
            dialog.dialog.close();
            send({ type: "home", pick, lobbyGeneration });
          },
          "fui-button-primary",
        )
      : control("Apply", apply, "fui-button-primary");
    if (host())
      content.push(managePick(index, claim && !owner ? apply : undefined));
    open(game.name, content, confirm, game.id);
  }

  function managePick(index: number, apply?: () => void) {
    const { config } = state;
    const original = config.picks[index]!;
    const actions = el("div", "", "party-edit-actions");
    if (apply) actions.append(control("Apply to Cup", apply));
    const swap = control("Swap game", () => chooseGame(index));
    const remove = control("Remove", () =>
      change({
        ...config,
        picks: config.picks.filter((_, i) => i !== index),
      }),
    );
    remove.disabled =
      config.picks.length <= Math.max(2, config.homePicks ? count() : 0);
    actions.append(swap, remove);
    if (!config.trailingPicks) {
      const move = (by: number) => {
        const picks = [...config.picks];
        picks.splice(index, 1);
        picks.splice(index + by, 0, original);
        change({ ...config, picks });
      };
      const earlier = control("Earlier", () => move(-1));
      const later = control("Later", () => move(1));
      earlier.disabled = index === 0;
      later.disabled = index === config.picks.length - 1;
      actions.append(earlier, later);
    }
    return actions;
  }

  // Joining can invalidate several doubles games simultaneously. Repair them
  // in one explicit host edit, retaining every still-playable choice.
  function fitGroup() {
    const { config } = state;
    const size = Math.max(config.picks.length, config.homePicks ? count() : 0);
    const replacements = partyGames.filter(
      (game) =>
        game.counts.includes(count()) &&
        !config.picks.some((pick) => pick.gameId === game.id),
    );
    const picks = Array.from({ length: size }, (_, index) => {
      const old = config.picks[index];
      if (old && partyGame(old.gameId)?.counts.includes(count())) {
        const fits: boolean = validPick(old, count());
        if (fits) return old;
        // Doubles partners rotate in sets of three.
        return { ...old, rounds: defaultPick(old.gameId, count()).rounds };
      }
      return defaultPick(replacements.shift()!.id, count());
    });
    change({ ...config, picks });
  }

  function refreshGrid(valid: boolean) {
    const { config, players, selfId } = state;
    const key = JSON.stringify([
      config,
      state.hostId,
      selfId,
      players.map((p) => [p.id, p.home, p.slot, p.name]),
    ]);
    if (key === gridKey) return;
    gridKey = key;
    const current = doc.activeElement;
    const focus = board.contains(current)
      ? current?.getAttribute("data-game")
      : null;
    board.replaceChildren();
    for (const [index, original] of config.picks.entries()) {
      const owner = players.find((p) => p.home?.gameId === original.gameId);
      const pick = owner?.home ?? original;
      const card = tile(partyGame(pick.gameId)!, pick, index);
      if (!validPick(original, count())) {
        card.append(el("span", "Needs a change", "party-mismatch"));
      } else if (config.homePicks) {
        const badge = el(
          "span",
          owner
            ? owner.id === selfId
              ? "Your pick"
              : owner.name
            : state.display
              ? "Open"
              : "Claim game",
          "party-home",
        );
        if (owner)
          badge.style.setProperty("--party-owner", partyColor(owner.slot));
        card.append(badge);
      }
      card.disabled = !valid;
      card.onclick = () => editor(index);
      board.append(card);
    }
    if (host() && !valid)
      board.append(control("Fit to group", fitGroup, "fui-button-primary"));
    else if (host() && config.picks.length < 6) {
      const add = control("Add game", () => chooseGame(), "party-add");
      add.prepend(el("span", "+"));
      board.append(add);
    }
    if (focus)
      board.querySelector<HTMLButtonElement>(`[data-game="${focus}"]`)?.focus();
  }

  function update(next: PartySnapshot) {
    if (!layout) {
      state = next;
      mount();
    }
    const configChanged = !sameConfig(state.config, next.config);
    const rosterChanged =
      state.hostId !== next.hostId ||
      state.players.length !== next.players.length;
    if (rosterChanged) history.length = 0;
    else if (
      configChanged &&
      host() &&
      validPartyConfig(state.config, count())
    ) {
      if (undoing && sameConfig(undoing, next.config)) history.pop();
      else {
        history.push(state.config);
        if (history.length > 24) history.shift();
      }
      undoing = undefined;
    }
    const viewing = dialog.dialog.open && dialog.dialog.dataset.editing;
    const ownerOf = (snapshot: PartySnapshot) =>
      snapshot.players.find((p) => p.home?.gameId === viewing)?.id;
    const newOwner = viewing && ownerOf(state) !== ownerOf(next);
    if (
      dialog.dialog.open &&
      (configChanged ||
        rosterChanged ||
        next.lobbyGeneration !== state.lobbyGeneration)
    )
      dialog.dialog.close();
    state = next;
    const { players, config, hostId, selfId, display, tvOnline } = state;
    if (dialog.dialog.open && newOwner)
      editor(config.picks.findIndex((p) => p.gameId === viewing));
    const self = players.find((p) => p.id === selfId);
    const valid: boolean = validPartyConfig(config, count());
    const needHome = config.homePicks && !self?.home && !display;
    roster.update(
      players.map((p) => ({
        id: p.id,
        name: p.id === selfId && !display ? `${p.name} (you)` : p.name,
        slot: p.slot,
        color: partyColor(p.slot),
        host: p.id === hostId,
        ready: p.online && p.ready,
        status: !p.online
          ? "Offline"
          : config.homePicks && !p.home
            ? "Picking"
            : p.ready
              ? "Ready"
              : "Waiting",
      })),
    );
    tv.update(config.shared, host());
    primary.hidden = display;
    primary.textContent = host()
      ? "Start Cup"
      : self?.ready
        ? "Unready"
        : "Ready";
    let blocker = "";
    if (!valid)
      blocker = !host()
        ? "Waiting for the host to adjust the lineup."
        : config.picks.some((pick) => !validPick(pick, count()))
          ? "Fit to group adjusts the highlighted games for this player count."
          : "Fit to group adds enough games for everyone to claim one.";
    else if (players.length < 2) blocker = "Invite a friend to start.";
    else if (config.shared && !tvOnline) blocker = "Waiting for the shared TV.";
    else if (players.some((p) => !p.online))
      blocker = "Waiting for players to reconnect.";
    else if (needHome) blocker = "Choose a game to defend.";
    else if (config.homePicks && players.some((p) => !p.home))
      blocker = "Waiting for home picks.";
    else if (players.some((p) => !p.ready))
      blocker = "Waiting for everyone to ready up.";
    primary.disabled = host() ? !!blocker : !valid || needHome || !self;
    primary.onclick = () =>
      send(
        host()
          ? { type: "start", revision: state.revision }
          : {
              type: "ready",
              ready: !self?.ready,
              lobbyGeneration: next.lobbyGeneration,
            },
      );
    menu.hidden = undo.hidden = !host();
    undo.disabled = history.length === 0;
    title.textContent = `${config.picks.length} games`;
    order.textContent = [
      config.homePicks ? "Home picks" : "Host picks",
      config.trailingPicks
        ? "Random opener, then last place picks"
        : "In order",
      config.shared ? "Shared TV" : "Own screens",
    ].join(" · ");
    status.textContent =
      blocker ||
      (host()
        ? "Everyone’s ready. Start the Cup!"
        : "Ready for the host to start.");
    refreshGrid(valid);
  }

  return {
    update,
    destroy() {
      doc.removeEventListener("keydown", onKey);
      if (dialog.dialog.open) dialog.dialog.close();
      layout?.dispose();
      shell.remove();
    },
  };
}
