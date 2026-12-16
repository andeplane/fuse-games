import { createLobbyElements } from "./lobby-elements.js";
import QRCode from "qrcode";
import {
  validPartyConfig,
  validPick,
  type PartyCommand,
  type PartyConfig,
  type PartySnapshot,
} from "fuse-network-protocol";
import { partyColor, type LobbyTools } from "./lobby-tools.js";
import { createGameGrid } from "./game-grid.js";
import { createSavedCups } from "./saved-cups.js";
export { partyColor, partyDuration } from "./lobby-tools.js";
import {
  createBackButton,
  createInviteCard,
  createRoomLayout,
  createSharedTvOption,
} from "fuse-ui";
import { safeStorage, type SafeStorage } from "fuse-ui/safe-storage";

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
  const { update, destroy } = new PartyLobby(root, send, device);
  return { update, destroy };
}

interface Readiness {
  valid: boolean;
  needHome: boolean;
  self: PartySnapshot["players"][number] | undefined;
}

class PartyLobby {
  private state!: PartySnapshot;
  private layout?: ReturnType<typeof createRoomLayout>;
  private undoing?: PartyConfig;
  private readonly history: PartyConfig[] = [];
  private readonly ui: ReturnType<typeof createLobbyElements>;
  private readonly undo: HTMLButtonElement;
  private readonly menu: HTMLButtonElement;
  private readonly tv: ReturnType<typeof createSharedTvOption>;
  private readonly saves: ReturnType<typeof createSavedCups>;
  private readonly grid: ReturnType<typeof createGameGrid>;
  private readonly host = () =>
    !this.state.display && this.state.selfId === this.state.hostId;
  private readonly count = () => Math.max(2, this.state.players.length);

  constructor(
    private readonly root: HTMLElement,
    private readonly send: (command: PartyCommand) => void,
    private readonly device: LobbyDevice,
  ) {
    this.ui = createLobbyElements(root);
    const {
      doc,
      el,
      dialog,
      control,
      open,
      field,
      selector,
      board,
      heading,
      title,
    } = this.ui;
    this.undo = control("Undo", this.undoEdit);
    this.undo.title = "Undo last change (Ctrl or ⌘ + Z)";
    const lobby = this;
    const tools: LobbyTools = {
      get state() {
        return lobby.state;
      },
      doc,
      el,
      dialog,
      control,
      open,
      field,
      selector,
      host: this.host,
      count: this.count,
      change: this.change,
    };
    this.saves = createSavedCups(tools, device.storage);
    this.grid = createGameGrid(tools, board, send, this.joinLink);
    this.menu = control("Saved Cups", this.saves.showSaves);
    heading.append(title, this.menu, this.undo);
    this.tv = createSharedTvOption({
      document: doc,
      onChange: (shared) => this.change({ ...this.state.config, shared }),
      onOpenScreen: () => device.openDisplay(this.joinLink(true)),
    });
    doc.addEventListener("keydown", this.onKey);
  }

  private readonly joinLink = (display: boolean) => {
    const here = new URL(this.device.href);
    const url = new URL(
      here.pathname.endsWith("/party") ? "./party/" : "./",
      here,
    );
    url.searchParams.set("room", this.state.code);
    if (display) url.searchParams.set("display", "1");
    if (here.searchParams.has("mute")) url.searchParams.set("mute", "");
    return url.href;
  };

  private mount() {
    const {
      doc,
      shell,
      roster,
      dialog,
      primary,
      heading,
      order,
      board,
      status,
    } = this.ui;
    const invite = createInviteCard({
      code: this.state.code,
      link: this.joinLink(false),
      document: doc,
      qr: this.device.qr,
    });
    this.layout = createRoomLayout({
      element: shell,
      heading: this.state.display ? "Cup TV" : "Cup room",
      roster,
      capacity: 5,
      slotColor: partyColor,
      layout: "configuration",
      invite: invite.element,
      extras: [this.tv.element],
      primaryAction: primary,
      actionsInHeader: true,
      mainMenuAction: createBackButton({
        document: doc,
        onBack: () => this.send({ type: "leave" }),
      }),
      configuration: [heading, order, status, board],
      onSettings: this.showSettings,
      autoSeat: false,
    });
    shell.append(dialog.dialog);
    this.root.replaceChildren(shell);
  }

  private readonly change = (config: PartyConfig, clearHomes = false) => {
    const { dialog } = this.ui;
    if (!this.host() || !validPartyConfig(config, this.count())) return false;
    if (dialog.dialog.open) dialog.dialog.close();
    if (
      !sameConfig(config, this.state.config) ||
      (clearHomes && this.state.players.some((p) => p.home))
    )
      this.send({
        type: "config",
        config,
        revision: this.state.revision,
        ...(clearHomes ? { clearHomes: true } : {}),
      });
    return true;
  };

  private readonly undoEdit = () => {
    const previous = this.history.at(-1);
    if (!previous || !this.host()) return;
    this.undoing = previous;
    this.change(previous);
  };
  private undoShortcut(event: KeyboardEvent) {
    return (
      !event.defaultPrevented &&
      !event.shiftKey &&
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === "z"
    );
  }
  private readonly onKey = (event: KeyboardEvent) => {
    const { doc, shell, dialog } = this.ui;
    if (
      !shell.isConnected ||
      !this.host() ||
      !this.undoShortcut(event) ||
      doc.activeElement?.matches("input,textarea,[contenteditable]")
    )
      return;
    if (dialog.dialog.open && dialog.body.querySelector(".party-saves")) {
      event.preventDefault();
      if (!event.repeat) this.saves.undoSave();
      return;
    }
    if (doc.querySelector("dialog[open]")) return;
    event.preventDefault();
    if (!event.repeat) this.undoEdit();
  };

  private readonly showSettings = () => {
    const { el, control, open, field, selector } = this.ui;
    const { config } = this.state;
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
    const apply = control(
      "Apply",
      () => this.change(draft()),
      "fui-button-primary",
    );
    const draft = () => ({
      ...config,
      homePicks: participation.value === "home",
      trailingPicks: sequence.value === "trailing",
    });
    const refresh = () => {
      const config = draft();
      apply.disabled = !validPartyConfig(config, this.count());
      note.textContent = apply.disabled
        ? "Add at least one game per player to enable home picks."
        : [
            config.homePicks
              ? "Pick a different home game each, then defend it."
              : "",
            config.trailingPicks ? "The opener is drawn at random." : "",
            this.host()
              ? "Everyone needs to ready up again after a change."
              : "Only the host can change Cup settings.",
          ]
            .filter(Boolean)
            .join(" ");
    };
    participation.onchange = sequence.onchange = refresh;
    participation.disabled = sequence.disabled = !this.host();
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
      this.host() ? apply : undefined,
    );
  };

  private startBlocker(
    { config, players, tvOnline }: PartySnapshot,
    { valid, needHome }: Readiness,
  ) {
    if (!valid) {
      if (!this.host()) return "Waiting for the host to adjust the lineup.";
      if (config.picks.some((pick) => !validPick(pick, this.count())))
        return "Fit to group adjusts the highlighted games for this player count.";
      return "Fit to group adds enough games for everyone to claim one.";
    }
    if (players.length < 2) return "Invite a friend to start.";
    if (config.shared && !tvOnline) return "Waiting for the shared TV.";
    if (players.some((p) => !p.online))
      return "Waiting for players to reconnect.";
    if (needHome) return "Choose a game to defend.";
    if (config.homePicks && players.some((p) => !p.home))
      return "Waiting for home picks.";
    if (players.some((p) => !p.ready))
      return "Waiting for everyone to ready up.";
    return "";
  }

  private updateRoster({
    players,
    config,
    hostId,
    selfId,
    display,
  }: PartySnapshot) {
    const { roster } = this.ui;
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
  }

  private trackChanges(
    next: PartySnapshot,
    {
      configChanged,
      rosterChanged,
    }: { configChanged: boolean; rosterChanged: boolean },
  ) {
    if (rosterChanged) this.history.length = 0;
    else if (
      configChanged &&
      this.host() &&
      validPartyConfig(this.state.config, this.count())
    ) {
      if (this.undoing && sameConfig(this.undoing, next.config))
        this.history.pop();
      else {
        this.history.push(this.state.config);
        if (this.history.length > 24) this.history.shift();
      }
      this.undoing = undefined;
    }
  }

  private reconcile(next: PartySnapshot) {
    const { dialog } = this.ui;
    const configChanged = !sameConfig(this.state.config, next.config);
    const rosterChanged =
      this.state.hostId !== next.hostId ||
      this.state.players.length !== next.players.length;
    this.trackChanges(next, { configChanged, rosterChanged });
    const viewing = dialog.dialog.open && dialog.dialog.dataset.editing;
    const ownerOf = (snapshot: PartySnapshot) =>
      snapshot.players.find((p) => p.home?.gameId === viewing)?.id;
    const newOwner = viewing && ownerOf(this.state) !== ownerOf(next);
    if (
      dialog.dialog.open &&
      (configChanged ||
        rosterChanged ||
        next.lobbyGeneration !== this.state.lobbyGeneration)
    )
      dialog.dialog.close();

    return { newOwner, viewing };
  }

  private setPrimary(next: PartySnapshot, readiness: Readiness) {
    const { primary } = this.ui;
    const { valid, needHome, self } = readiness;
    const { display } = next;
    primary.hidden = display;
    primary.textContent = this.host()
      ? "Start Cup"
      : self?.ready
        ? "Unready"
        : "Ready";
    const blocker = this.startBlocker(this.state, readiness);
    primary.disabled = this.host() ? !!blocker : !valid || needHome || !self;
    primary.onclick = () =>
      this.send(
        this.host()
          ? { type: "start", revision: this.state.revision }
          : {
              type: "ready",
              ready: !self?.ready,
              lobbyGeneration: next.lobbyGeneration,
            },
      );
    return blocker;
  }

  private describe(config: PartyConfig, blocker: string) {
    const { title, order, status } = this.ui;
    this.menu.hidden = this.undo.hidden = !this.host();
    this.undo.disabled = this.history.length === 0;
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
      (this.host()
        ? "Everyone’s ready. Start the Cup!"
        : "Ready for the host to start.");
  }

  readonly update = (next: PartySnapshot) => {
    const { dialog } = this.ui;
    if (!this.layout) {
      this.state = next;
      this.mount();
    }
    const { newOwner, viewing } = this.reconcile(next);
    this.state = next;
    const { players, config, selfId, display } = this.state;
    if (dialog.dialog.open && newOwner)
      this.grid.editor(config.picks.findIndex((p) => p.gameId === viewing));
    const self = players.find((p) => p.id === selfId);
    const valid: boolean = validPartyConfig(config, this.count());
    const needHome = config.homePicks && !self?.home && !display;
    this.updateRoster(this.state);
    this.tv.update(config.shared, this.host());
    const blocker = this.setPrimary(next, { valid, needHome, self });
    this.describe(config, blocker);
    this.grid.refreshGrid(valid);
  };

  readonly destroy = () => {
    const { doc, dialog, shell } = this.ui;
    doc.removeEventListener("keydown", this.onKey);
    if (dialog.dialog.open) dialog.dialog.close();
    this.layout?.dispose();
    shell.remove();
  };
}
