import { createDemoPresenceService } from "../friends/demoPresenceService";
import type { FriendsDeps } from "../friends/friendsDepsContext";
import { FriendsDepsContext } from "../friends/friendsDepsContext";
import type { MessengerReadStore } from "../friends/messengerRead";
import {
  createMessengerReadStore,
  MessengerReadContext,
} from "../friends/messengerRead";
import type { PresenceService } from "../friends/presenceService";
import { PresenceServiceContext } from "../friends/presenceService";
import type { NetworkDeps } from "../network/networkDeps";
import { NetworkDepsContext } from "../network/networkDeps";
import {
  MemoryRecentRoomsStore,
  RecentRoomsStoreContext,
} from "../network/recentRooms";
import type { RoomDirectory } from "../network/roomDirectory";
import {
  RoomDirectoryContext,
  UNSUPPORTED_ROOM_DIRECTORY,
} from "../network/roomDirectory";
import type { RoomLauncher } from "../network/roomLauncher";
import { RoomLauncherContext } from "../network/roomLauncher";
import type { DialUpDeps } from "../sounds/dialup/dialUpDepsContext";
import { DialUpDepsContext } from "../sounds/dialup/dialUpDepsContext";
import {
  DialUpSessionContext,
  MemoryDialUpSession,
} from "../sounds/dialup/dialUpSession";
import { ManualScheduler } from "./dialUpDeps";
import { provider } from "./testProvider";
/** A scheduler a test fires by hand: `timers.fire()` runs every pending callback in order. */
export type ManualTimers = {
  schedule: FriendsDeps["schedule"];
  /** Runs what is due (everything, or only what was scheduled within `withinMs`). */
  fire: (withinMs?: number) => void;
  pending: () => number;
};

export function createManualTimers(): ManualTimers {
  let pending: { id: number; delayMs: number; callback: () => void }[] = [];
  let nextId = 0;
  return {
    schedule: (callback, delayMs) => {
      const id = nextId++;
      pending.push({ id, delayMs, callback });
      return () => {
        pending = pending.filter((timer) => timer.id !== id);
      };
    },
    fire: (withinMs = Number.POSITIVE_INFINITY) => {
      const due = pending.filter((timer) => timer.delayMs <= withinMs);
      pending = pending.filter((timer) => timer.delayMs > withinMs);
      for (const timer of due) timer.callback();
    },
    pending: () => pending.length,
  };
}

export function createTestFriendsDeps(
  timers: ManualTimers,
  overrides: Partial<FriendsDeps> = {},
): FriendsDeps {
  return {
    now: () => Date.UTC(1998, 5, 25, 12, 34),
    schedule: timers.schedule,
    playAlert: vi.fn(),
    copyText: vi.fn(async () => undefined),
    ...overrides,
  };
}

/** A fixed clock, a mouse-driven device and timers that never fire on their own (`tick` runs every scheduled callback once). */
export function createTestNetworkDeps(
  overrides: Partial<NetworkDeps> = {},
): NetworkDeps & { tick: () => void } {
  const callbacks = new Set<() => void>();
  return {
    now: () => Date.UTC(1998, 5, 25, 12, 34),
    finePointer: () => true,
    every: (callback) => {
      callbacks.add(callback);
      return () => {
        callbacks.delete(callback);
      };
    },
    tick: () => callbacks.forEach((callback) => callback()),
    ...overrides,
  };
}

export type NetworkOptions = {
  /** Defaults to an offline session, so Network-style windows go through Dial-Up Networking first. */
  dialUpSession?: MemoryDialUpSession;
  /** Defaults to a manual scheduler, so the handshake's status lines advance only when a test says. */
  dialUpDeps?: DialUpDeps;
  /** Defaults to an empty in-memory list. */
  recentRooms?: MemoryRecentRoomsStore;
  /** Defaults to the production "unsupported" directory (the service lists no rooms). */
  roomDirectory?: RoomDirectory;
  /** Defaults to the built-in launcher over `prefsStore`; pass one to observe joins directly. */
  roomLauncher?: RoomLauncher;
  networkDeps?: Partial<NetworkDeps>;
  /** Defaults to the demo presence service, signed out, over the manual scheduler in `friendsDeps`. */
  presence?: PresenceService;
  friendsDeps?: Partial<FriendsDeps>;
  /** Which chats this browser has shown; defaults to an empty in-memory store. */
  messengerRead?: MessengerReadStore;
};
export function createNetworkFixture(options: NetworkOptions) {
  const dialUpSession = options.dialUpSession ?? new MemoryDialUpSession();
  const dialUpDeps = options.dialUpDeps ?? new ManualScheduler();
  const recentRooms = options.recentRooms ?? new MemoryRecentRoomsStore();
  const roomDirectory = options.roomDirectory ?? UNSUPPORTED_ROOM_DIRECTORY;
  const roomLauncher = options.roomLauncher ?? null;
  const networkDeps = createTestNetworkDeps(options.networkDeps);
  const friendTimers = createManualTimers();
  const friendsDeps = createTestFriendsDeps(friendTimers, options.friendsDeps);
  const presence =
    options.presence ??
    createDemoPresenceService({
      schedule: friendsDeps.schedule,
      signedIn: false,
    });
  return {
    dialUpSession,
    dialUpDeps,
    recentRooms,
    roomDirectory,
    networkDeps,
    friendTimers,
    friendsDeps,
    presence,
    presenceServiceProviders: [
      provider(PresenceServiceContext, presence),
      provider(FriendsDepsContext, friendsDeps),
      provider(
        MessengerReadContext,
        options.messengerRead ?? createMessengerReadStore(undefined),
      ),
      provider(RecentRoomsStoreContext, recentRooms),
      provider(RoomDirectoryContext, roomDirectory),
      provider(RoomLauncherContext, roomLauncher),
      provider(NetworkDepsContext, networkDeps),
    ],
    dialUpSessionProviders: [
      provider(DialUpSessionContext, dialUpSession),
      provider(DialUpDepsContext, dialUpDeps),
    ],
  };
}
