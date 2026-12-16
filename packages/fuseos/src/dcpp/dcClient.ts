import type { FuseTrack } from "../winamp/fuseTracks";

import type { FileListFolder } from "./fileList";
import { userFileList } from "./fileList";
import type { Hub } from "./hubs";
import { findHub, FUSEHUB } from "./hubs";
import type { Random } from "./rng";
import { randomInt } from "./rng";
import type {
  CatalogueFile,
  Delivery,
  SearchQuery,
  SearchResult,
} from "./search";
import { JOKE_FILES, repoFiles, runSearch, trackFiles } from "./search";
import type { HubUser } from "./users";
import { generateUsers, selfUser, sortUsers } from "./users";

/** A pending timer, opaque to the code that holds it. */
export type TimerHandle = unknown;

/** Everything the fake network needs from outside: time, timers and a seeded random source. */
export type DcClientDeps = {
  random: Random;
  now: () => number;
  setTimeout: (callback: () => void, ms: number) => TimerHandle;
  clearTimeout: (handle: TimerHandle) => void;
  hubs: readonly Hub[];
  tracks: readonly FuseTrack[];
};

export type ChatKind = "chat" | "status" | "me";

export type ChatLine = {
  id: number;
  time: number;
  kind: ChatKind;
  /** Absent for status lines ("*** Connected"). */
  nick?: string;
  text: string;
};

export type HubStatus = "connecting" | "connected" | "disconnected";

export type HubConnection = {
  address: string;
  hub: Hub;
  status: HubStatus;
  users: HubUser[];
  chat: ChatLine[];
  /** Where the hub asked you to go (Follow redirect). */
  redirect?: string;
  /** When the share check will kick you, if it will. */
  kickAt?: number;
};

export type TransferState =
  "connecting" | "running" | "waiting" | "failed" | "done";

export type QueueItem = {
  id: string;
  file: string;
  path: string;
  size: number;
  nick: string;
  hub: string;
  hubAddress: string;
  delivery: Delivery;
  added: number;
  state: TransferState;
  downloaded: number;
  /** Bytes per second right now. */
  speed: number;
  /** What the Status column says. */
  status: string;
  /** The last error, for the Errors column. */
  error?: string;
  startedAt?: number;
  ip: string;
};

export type FinishedItem = {
  id: string;
  time: number;
  file: string;
  path: string;
  nick: string;
  hub: string;
  size: number;
  speed: number;
  delivery: Delivery;
};

export type ShareDir = { virtualName: string; directory: string; size: number };

export type SearchState = {
  status: "idle" | "searching" | "done";
  query?: SearchQuery;
  results: SearchResult[];
  message: string;
};

export type FileListView = {
  nick: string;
  hubAddress: string;
  root: FileListFolder;
};

export type DcState = {
  nick: string;
  shareDirs: ShareDir[];
  hubs: HubConnection[];
  queue: QueueItem[];
  finished: FinishedItem[];
  search: SearchState;
  fileLists: FileListView[];
  downloadedTotal: number;
  uploadedTotal: number;
  /** The newest line of the main status bar ("Search for 'x' sent", "File list downloaded"). */
  statusText: string;
};

/** What a finished download hands the desktop. */
export type DeliveryEvent = { item: FinishedItem };

import { HubActivity, hubKey } from "./hubActivity";
export { KICK_DELAY_MS, FAKE_SHARE_DELAY_MS } from "./hubActivity";
export const CONNECT_DELAY_MS = 800;
export const CHECK_DELAY_MS = 1_500;
export const SEARCH_DELAY_MS = 900;
export { TICK_MS, RESUME_AT } from "./dcTransfers";
import { DcTransfers } from "./dcTransfers";
/** How many results a search keeps, like a hub's flood limit. */
export const SEARCH_LIMIT = 500;
const MAX_CHAT = 300;

const shareTotal = (dirs: readonly ShareDir[]) =>
  dirs.reduce((sum, dir) => sum + dir.size, 0);

/**
 * The pretend Direct Connect network. Holds the client's whole state, drives hubs, searches and transfers
 * with the injected timers and random source, and tells listeners whenever anything changed. Nothing here
 * opens a socket: every hub, user and file is made up (see `hubs.ts`, `users.ts` and `search.ts`).
 */
export class DcClient {
  private state: DcState;
  private readonly listeners = new Set<() => void>();
  private readonly deliveryListeners = new Set<
    (event: DeliveryEvent) => void
  >();
  /** Pending timers per owner key ("hub:<address>", "transfer:<id>", "search"), so closing cancels them. */
  private readonly timers = new Map<string, Set<TimerHandle>>();
  private repo: readonly { path: string; size: number }[] = [];
  private lineId = 0;
  private readonly transfers: DcTransfers;

  private readonly activity: HubActivity;
  constructor(private readonly deps: DcClientDeps) {
    this.state = {
      nick: `fuse_user${randomInt(deps.random, 100, 999)}`,
      shareDirs: [],
      hubs: [],
      queue: [],
      finished: [],
      search: { status: "idle", results: [], message: "" },
      fileLists: [],
      downloadedTotal: 0,
      uploadedTotal: 0,
      statusText: "",
    };
    this.transfers = new DcTransfers(deps, {
      getState: this.getState,
      set: (next) => this.set(next),
      schedule: (owner, ms, callback) => this.schedule(owner, ms, callback),
      cancel: (owner) => this.cancel(owner),
      delivered: (item) =>
        this.deliveryListeners.forEach((listener) => listener({ item })),
    });
    this.activity = new HubActivity(deps, {
      nick: () => this.state.nick,
      fileCount: () => this.repo.length,
      shared: () => this.shared(),
      connection: (address) => this.connection(address),
      updateHub: (address, patch) => this.updateHub(address, patch),
      line: (address, kind, text, nick) => this.line(address, kind, text, nick),
      disconnected: (address) => this.disconnected(address),
      schedule: (owner, ms, run) => this.schedule(owner, ms, run),
      cancel: (owner) => this.cancel(owner),
    });
  }

  // --- store plumbing -------------------------------------------------------------------------

  getState = (): DcState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  onDelivered(listener: (event: DeliveryEvent) => void): () => void {
    this.deliveryListeners.add(listener);
    return () => {
      this.deliveryListeners.delete(listener);
    };
  }

  private set(next: Partial<DcState>): void {
    this.state = { ...this.state, ...next };
    this.listeners.forEach((listener) => listener());
  }

  private schedule(owner: string, ms: number, callback: () => void): void {
    const owned = this.timers.get(owner) ?? new Set<TimerHandle>();
    this.timers.set(owner, owned);
    const handle = this.deps.setTimeout(() => {
      owned.delete(handle);
      callback();
    }, ms);
    owned.add(handle);
  }

  private cancel(owner: string): void {
    this.timers.get(owner)?.forEach((handle) => this.deps.clearTimeout(handle));
    this.timers.delete(owner);
  }

  /** Stops every timer; the window calls this when it closes. */
  dispose(): void {
    for (const owner of [...this.timers.keys()]) this.cancel(owner);
    this.transfers.stop();
    this.listeners.clear();
    this.deliveryListeners.clear();
  }

  /** A line for the main status bar ("Hub list downloaded"). */
  note(text: string): void {
    this.set({ statusText: text });
  }

  // --- sharing ---------------------------------------------------------------------------------

  /** The C:\ drive's files (the build manifest), for the share size and FuseHub's search results. */
  setRepoFiles(files: readonly { path: string; size: number }[]): void {
    this.repo = files;
    const size = files.reduce((sum, file) => sum + file.size, 0);
    if (this.state.shareDirs.some((dir) => dir.directory === "C:\\"))
      this.setShareDirs(
        this.state.shareDirs.map((dir) =>
          dir.directory === "C:\\" ? { ...dir, size } : dir,
        ),
      );
  }

  /** What sharing C:\ would add: the whole repository. */
  repoSize(): number {
    return this.repo.reduce((sum, file) => sum + file.size, 0);
  }

  shared(): number {
    return shareTotal(this.state.shareDirs);
  }

  setNick(nick: string): void {
    const trimmed = nick.trim().replace(/[\s$|<>]/g, "_");
    if (trimmed) this.set({ nick: trimmed });
  }

  setShareDirs(dirs: ShareDir[]): void {
    this.set({ shareDirs: dirs });
    const shared = this.shared();
    for (const connection of this.state.hubs) {
      if (connection.status !== "connected") continue;
      this.updateHub(connection.address, (hub) => ({
        ...hub,
        users: hub.users.map((user) =>
          user.nick === this.state.nick ? { ...user, shared } : user,
        ),
      }));
      this.activity.checkShare(connection.address);
    }
  }

  // --- hubs ------------------------------------------------------------------------------------

  connection(address: string): HubConnection | undefined {
    return this.state.hubs.find((hub) => hub.address === address);
  }

  private updateHub(
    address: string,
    patch: (hub: HubConnection) => HubConnection,
  ): void {
    this.set({
      hubs: this.state.hubs.map((hub) =>
        hub.address === address ? patch(hub) : hub,
      ),
    });
  }

  private line(
    address: string,
    kind: ChatKind,
    text: string,
    nick?: string,
  ): void {
    const entry: ChatLine = {
      id: (this.lineId += 1),
      time: this.deps.now(),
      kind,
      text,
      ...(nick === undefined ? {} : { nick }),
    };
    this.updateHub(address, (hub) => ({
      ...hub,
      chat: [...hub.chat, entry].slice(-MAX_CHAT),
    }));
  }

  /** Opens a hub (or reconnects a dropped one). Unknown addresses fail like a dead dyndns name. */
  connect(address: string): void {
    const hub = findHub(this.deps.hubs, address);
    const existing = this.connection(address);
    if (existing && existing.status !== "disconnected") return;
    this.cancel(hubKey(address));
    const fallback: Hub = {
      name: address,
      description: "",
      address,
      users: 0,
      shared: 0,
      minShare: 0,
      rule: "open",
      bot: "Hub",
      op: "Hub",
      motd: [],
    };
    const connection: HubConnection = {
      address,
      hub: hub ?? fallback,
      status: "connecting",
      users: [],
      chat: existing?.chat ?? [],
    };
    this.set({
      hubs: existing
        ? this.state.hubs.map((entry) =>
            entry.address === address ? connection : entry,
          )
        : [...this.state.hubs, connection],
    });
    this.line(address, "status", `*** Connecting to ${address}...`);
    this.schedule(hubKey(address), CONNECT_DELAY_MS, () => {
      if (!hub) {
        this.line(address, "status", "*** Connection timeout");
        this.disconnected(address);
        return;
      }
      this.connected(hub);
    });
  }

  private connected(hub: Hub): void {
    const address = hub.address;
    this.line(address, "status", "*** Connected");
    if (hub.rule === "full" && hub.redirectTo) {
      this.line(
        address,
        "chat",
        `This hub is full (${hub.users}/${hub.users}). Please try ${hub.redirectTo}`,
        hub.bot,
      );
      this.line(
        address,
        "status",
        `*** Redirect request received to a hub that's already connected or full. Use Follow redirect to go to ${hub.redirectTo}`,
      );
      this.updateHub(address, (entry) => ({
        ...entry,
        redirect: hub.redirectTo,
      }));
      this.disconnected(address);
      return;
    }
    const users = sortUsers([
      ...generateUsers(this.deps.random, hub, Math.min(hub.users, 250)),
      selfUser(this.state.nick, this.shared()),
    ]);
    this.updateHub(address, (entry) => ({
      ...entry,
      status: "connected",
      users,
    }));
    for (const text of hub.motd) this.line(address, "chat", text, hub.bot);
    this.schedule(hubKey(address), CHECK_DELAY_MS, () =>
      this.activity.checkShare(address),
    );
    this.activity.chatter(address);
  }

  private disconnected(address: string): void {
    this.cancel(hubKey(address));
    this.cancel(`${hubKey(address)}:kick`);
    this.updateHub(address, (entry) => {
      const { kickAt: _kickAt, ...rest } = entry;
      return { ...rest, status: "disconnected", users: [] };
    });
    this.line(address, "status", "*** Disconnected");
  }

  /** Reconnect (the toolbar's Reconnect on the active hub). */
  reconnect(address: string): void {
    const connection = this.connection(address);
    if (!connection) return;
    if (connection.status !== "disconnected") this.disconnected(address);
    this.connect(address);
  }

  /** Follow redirect: goes where a full hub pointed. */
  followRedirect(address: string): string | undefined {
    const target = this.connection(address)?.redirect;
    if (target) this.connect(target);
    return target;
  }

  closeHub(address: string): void {
    this.cancel(hubKey(address));
    this.cancel(`${hubKey(address)}:kick`);
    this.set({
      hubs: this.state.hubs.filter((hub) => hub.address !== address),
    });
  }

  /** Main chat. `/clear` empties the window; everything else is said out loud. */
  sendChat(address: string, text: string): void {
    const message = text.trim();
    const connection = this.connection(address);
    if (!message || !connection) return;
    if (message === "/clear") {
      this.updateHub(address, (entry) => ({ ...entry, chat: [] }));
      return;
    }
    if (connection.status !== "connected") {
      this.line(address, "status", "*** Not connected");
      return;
    }
    if (message.startsWith("/me ")) {
      this.line(address, "me", message.slice(4), this.state.nick);
      return;
    }
    this.line(address, "chat", message, this.state.nick);
    this.activity.reply(connection, message);
  }

  /** The files a connected hub's people share: FuseHub has the repository and the soundtrack. */
  private hubFiles(address: string): CatalogueFile[] {
    if (address === FUSEHUB)
      return [
        ...trackFiles(this.deps.tracks),
        ...JOKE_FILES,
        ...repoFiles(this.repo),
      ];
    return [...JOKE_FILES];
  }

  // --- search ----------------------------------------------------------------------------------

  private searchSources(query: SearchQuery) {
    return this.state.hubs
      .filter(
        (hub) =>
          hub.status === "connected" &&
          (query.hubs === undefined || query.hubs.includes(hub.address)),
      )
      .map((hub) => ({
        hubName: hub.hub.name,
        hubAddress: hub.address,
        users: hub.users.filter((user) => user.nick !== this.state.nick),
        files: this.hubFiles(hub.address),
      }));
  }
  private reportSearch(search: SearchState, statusText = search.message) {
    this.set({ search, statusText });
  }
  search(query: SearchQuery): void {
    this.cancel("search");
    const text = query.text.trim();
    if (!text) return;
    const sources = this.searchSources(query);
    if (sources.length === 0) {
      this.reportSearch({
        status: "done",
        query,
        results: [],
        message: "You are not connected to any hubs",
      });
      return;
    }
    this.reportSearch({
      status: "searching",
      query,
      results: [],
      message: `Searching for ${text}...`,
    });
    this.schedule("search", SEARCH_DELAY_MS, () => {
      const results = runSearch(
        this.deps.random,
        sources,
        { ...query, text },
        SEARCH_LIMIT,
      );
      this.reportSearch(
        {
          status: "done",
          query,
          results,
          message: `${results.length} item${results.length === 1 ? "" : "s"}`,
        },
        `Search for '${text}' done, ${results.length} results`,
      );
    });
  }

  // --- file lists ------------------------------------------------------------------------------

  /** Get file list: a made-up tree of what that person shares. */
  openFileList(nick: string, hubAddress: string): FileListView {
    const existing = this.state.fileLists.find(
      (list) => list.nick === nick && list.hubAddress === hubAddress,
    );
    if (existing) return existing;
    const view: FileListView = {
      nick,
      hubAddress,
      root: userFileList(this.deps.random, this.hubFiles(hubAddress)),
    };
    this.set({
      fileLists: [...this.state.fileLists, view],
      statusText: `File list of ${nick} downloaded`,
    });
    return view;
  }

  closeFileList(nick: string, hubAddress: string): void {
    this.set({
      fileLists: this.state.fileLists.filter(
        (list) => !(list.nick === nick && list.hubAddress === hubAddress),
      ),
    });
  }

  // --- downloads -------------------------------------------------------------------------------

  /** Adds a file to the Download Queue and starts it. */
  download(source: {
    file: string;
    path: string;
    size: number;
    nick: string;
    hub: string;
    hubAddress: string;
    delivery: Delivery;
  }): QueueItem {
    return this.transfers.download(source);
  }
  /** Retry a failed or waiting item (Search for alternates was too 2004). */
  retry(id: string): void {
    this.transfers.retry(id);
  }

  /** Removes from the queue (and the Transfers pane); a running one is cancelled. */
  remove(id: string): void {
    this.cancel(`transfer:${id}`);
    this.set({ queue: this.state.queue.filter((item) => item.id !== id) });
  }

  /** Clear the queue of finished rows (DC++ hid those from the Transfers pane by itself). */
  removeFinished(): void {
    this.set({
      queue: this.state.queue.filter((item) => item.state !== "done"),
    });
  }

  clearFinished(): void {
    this.set({ finished: [] });
  }
}
