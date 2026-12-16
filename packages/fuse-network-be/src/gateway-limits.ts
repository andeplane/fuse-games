import { RoomError, digest, type RoomRecord } from "./room-store.js";
import {
  MAX_ADMITTED_SOCKETS,
  MAX_SOCKETS_PER_ADDRESS,
} from "./socket-capacity.js";

/** Socket upgrades hold their slot to close. A long poll uses the same instance ceiling. */
export class GatewayCapacity {
  private capacityUsed = 0;
  private partyPolls = 0;
  private addresses = new Map<string, number>();
  private get reserved() {
    return this.capacityUsed + this.partyPolls;
  }
  // A parked HTTP request occupies the same Cloud Run concurrency as a WebSocket.
  // Share their ceiling, leaving separate headroom for upgrades and short requests.
  reservePartyPoll() {
    if (this.reserved >= MAX_ADMITTED_SOCKETS) return;
    this.partyPolls++;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.partyPolls--;
    };
  }
  measure(admitted: number) {
    return {
      admitted,
      reserved: this.reserved,
      partyPolls: this.partyPolls,
      limit: MAX_ADMITTED_SOCKETS,
      addresses: this.addresses.size,
      perAddressLimit: MAX_SOCKETS_PER_ADDRESS,
      maxAddressUsage: Math.max(0, ...this.addresses.values()),
    };
  }
  reserveSocket(address: string, untilClosed?: Promise<void>) {
    const key = digest(`socket:${address}`);
    const count = this.addresses.get(key) ?? 0;
    if (
      this.reserved >= MAX_ADMITTED_SOCKETS ||
      count >= MAX_SOCKETS_PER_ADDRESS
    )
      throw new RoomError(503, "Socket capacity reached; retry later");
    this.capacityUsed++;
    this.addresses.set(key, count + 1);
    let reserved = true;
    return () => {
      if (!reserved) return;
      reserved = false;
      const release = () => {
        this.capacityUsed--;
        const remaining = (this.addresses.get(key) ?? 1) - 1;
        if (remaining) this.addresses.set(key, remaining);
        else this.addresses.delete(key);
      };
      if (untilClosed) void untilClosed.then(release);
      else release();
    };
  }
}

export interface Bucket {
  tokens: number;
  at: number;
}
export function take(
  bucket: Bucket,
  now: number,
  {
    burst,
    perSecond,
    cost = 1,
  }: { burst: number; perSecond: number; cost?: number },
): boolean {
  bucket.tokens = Math.min(
    burst,
    bucket.tokens + (Math.max(0, now - bucket.at) * perSecond) / 1000,
  );
  bucket.at = now;
  if (bucket.tokens < cost) return false;
  bucket.tokens -= cost;
  return true;
}
// docs/design/signalling-abuse-isolation.md carries the arithmetic behind these.
/**
 * Frames and bytes one connection may send per second, of any kind: above the largest honest mesh negotiation
 * (5 links × 67 frames, about 110 kB). Every member links to as many peers as the creator, and gameplay never
 * transits the service, so the creator has no larger allowance.
 */
const FRAMES_PER_SECOND = 400,
  BYTES_PER_SECOND = 256_000;
/** Frames and bytes one connection may have waiting on the database or the bus: the memory the old 64 × 32 kB cap allowed. */
const PENDING_FRAMES = 400,
  PENDING_BYTES = 2_000_000;
/** One link's negotiation: a description, the 64 candidates `RemoteSignal` will hold, end markers, and a restart offer on top. */
const LINK_BURST = 80;
/** Refills a whole negotiation within the 8 s ICE restart interval. */
const LINK_PER_SECOND = 10;
/**
 * Frames that name no current connection (an unknown member, or a connection id the gateway's view has replaced) are
 * never relayed and each costs a database read, so they share one small bucket. An honest page sends a handful, in the
 * moment between a peer's reload and hearing of it.
 */
const STRANGER_BURST = 16,
  STRANGER_PER_SECOND = 1;
/** The heartbeat is one `time` frame every 2 s, with a few more around a welcome or a lease change. */
export const TIME_BURST = 8,
  TIME_PER_SECOND = 2;
/**
 * What one room may publish to one other gateway, in billed kilobytes (a frame counts as at least one): the receiving
 * dedupe window, 512 ids per 10 s, seen from the side that pays for the publish. Anything above it would be dropped on
 * arrival anyway. Kept per gateway, not per connection or view, so reconnecting or minting a token buys nothing.
 */
const PUBLISH_BURST = 512,
  PUBLISH_PER_SECOND = 51.2,
  PUBLISH_ROOMS = 4096;
/** Refused frames tolerated before the connection counts as a flood, and how fast that tolerance returns. */
export const FLOOD_BURST = 400,
  FLOOD_PER_SECOND = 50;
export const NOTICE_INTERVAL_MS = 1000;
/**
 * The room-level allowances above (publishes, the dedupe window that mirrors them, the flood tolerance) were sized
 * for a room of six. A room with more members has that many times more links to negotiate, so each grows in
 * proportion to the room's membership and never shrinks below its base. A member is a socket, and sockets are what
 * an instance has a fixed number of, so the deployment-wide worst case stays the room of two.
 */
const BASELINE_MEMBERS = 6;
export const membershipScale = (room: RoomRecord | undefined): number =>
  Math.max(1, (room ? Object.keys(room.members).length : 0) / BASELINE_MEMBERS);
/** How long, and for how many members, a gateway remembers whom it closed for flooding. */
const FLAG_MS = 60_000,
  FLAGS = 1024;

export interface SignallingCounters {
  window: number;
  count: number;
  bytes: number;
  pending: number;
  pendingBytes: number;
  /** One signalling bucket per target member; "" is shared by every frame that names no current connection. */
  signals: Map<string, Bucket>;
  /** This member was closed for flooding moments ago: its links start without the negotiation burst. */
  flagged: boolean;
}

export function exceededFrameBudget(
  client: SignallingCounters,
  { now, bytes }: { now: number; bytes: number },
): boolean {
  if (now - client.window >= 1000) {
    client.window = now;
    client.count = 0;
    client.bytes = 0;
  }
  return (
    ++client.count > FRAMES_PER_SECOND ||
    (client.bytes += bytes) > BYTES_PER_SECOND ||
    client.pending >= PENDING_FRAMES ||
    client.pendingBytes + bytes > PENDING_BYTES
  );
}

export class GatewayLimits {
  private flags = new Map<string, number>();
  private publishes = new Map<string, Bucket>();
  constructor(private readonly clock: { now(): number }) {}
  get entries() {
    return this.flags.size + this.publishes.size;
  }
  flagged({
    room: code,
    member: id,
  }: {
    room: string;
    member: string;
  }): boolean {
    return (this.flags.get(`${code}:${id}`) ?? 0) > this.clock.now();
  }
  flag(
    { room: code, member: id }: { room: string; member: string },
    now: number,
  ): void {
    // Re-inserting keeps the map in expiry order, so the sweep stops at the first entry still in force.
    const flag = `${code}:${id}`;
    this.flags.delete(flag);
    for (const [key, until] of this.flags)
      if (until <= now || this.flags.size >= FLAGS) this.flags.delete(key);
      else break;
    this.flags.set(flag, now + FLAG_MS);
  }
  /**
   * A target's current connection has its own bucket. Everything else shares the strangers' bucket: an unknown member,
   * or a connection id this gateway's view has replaced. Those frames are never relayed and each costs a database
   * read, so naming strangers or stale connections mints neither allowance nor reads.
   */
  takeSignal(
    client: SignallingCounters,
    room: RoomRecord,
    to: string,
    targetConnectionId: unknown,
    now: number,
  ): boolean {
    const current =
      Object.hasOwn(room.members, to) &&
      (targetConnectionId === undefined ||
        room.members[to]!.connectionId === targetConnectionId);
    const bucket = this.signalBucket(client, room, current ? to : "");
    return current
      ? take(bucket, now, { burst: LINK_BURST, perSecond: LINK_PER_SECOND })
      : take(bucket, now, {
          burst: STRANGER_BURST,
          perSecond: STRANGER_PER_SECOND,
        });
  }
  private signalBucket(
    client: SignallingCounters,
    room: RoomRecord,
    key: string,
  ): Bucket {
    let bucket = client.signals.get(key);
    if (!bucket) {
      // A long-lived connection keeps a bucket per current member and one for strangers, never one per member it ever saw.
      for (const id of client.signals.keys())
        if (id && !Object.hasOwn(room.members, id)) client.signals.delete(id);
      bucket = {
        tokens: !key
          ? STRANGER_BURST
          : client.flagged
            ? LINK_PER_SECOND
            : LINK_BURST,
        at: this.clock.now(),
      };
      client.signals.set(key, bucket);
    }
    return bucket;
  }
  /** Charged only when a frame is about to be published; same-gateway relays cost nothing and are not counted. */
  takePublish({
    code,
    destination,
    bytes,
    now,
    scale,
  }: {
    code: string;
    destination: string;
    bytes: number;
    now: number;
    scale: number;
  }): boolean {
    const key = `${code}:${destination}`;
    let bucket = this.publishes.get(key);
    // Re-inserting keeps the map oldest-first; a bucket idle for a whole refill is full again, so forgetting it changes nothing.
    this.publishes.delete(key);
    for (const [other, idle] of this.publishes)
      if (now - idle.at >= (PUBLISH_BURST / PUBLISH_PER_SECOND) * 1000)
        this.publishes.delete(other);
      else break;
    if (!bucket && this.publishes.size >= PUBLISH_ROOMS) return false;
    bucket ??= { tokens: PUBLISH_BURST * scale, at: now };
    this.publishes.set(key, bucket);
    return take(bucket, now, {
      burst: PUBLISH_BURST * scale,
      perSecond: PUBLISH_PER_SECOND * scale,
      cost: Math.max(1, bytes / 1000),
    });
  }
}
