import { isCurrentLinkCallback } from "./link-callback.js";
import { GAMEPLAY_BUFFER_LIMIT, PROBE_BUFFER_LIMIT } from "./link-send-gate.js";
import type { Link } from "./peer-mesh.js";
import type { PeerSession } from "./peer-session.js";

/** The unreliable channel skips a cadence send once this much is queued; a stale packet is worse than none. */
export const FAST_BUFFER_LIMIT = 16_000;

/** Shared sequence numbers and delivery rules for the reliable and tick channels. */
export class PeerChannels {
  constructor(
    private readonly session: PeerSession,
    private readonly links: ReadonlyMap<string, Link>,
  ) {}

  // Macrotask deferral that background timer throttling cannot delay (a throttled setTimeout would pong a
  // screen-off phone a second late, fail LinkHealth and force-re-offer a healthy channel every 8 s).
  private readonly deferred: Array<() => void> = [];
  private defer(task: () => void): void {
    this.deferred.push(task);
    this.session.deps.defer(() => this.deferred.shift()?.());
  }
  private seq = 0;

  private received = new Map<string, Set<number>>();
  forget(id: string): void {
    this.received.delete(id);
  }
  reset(): void {
    this.received.clear();
  }
  cancelDeferred(): void {
    this.deferred.length = 0;
  }

  receive(
    id: string,
    envelope: { id: number; data: unknown; sender: string; receiver: string },
  ): void {
    if (
      !envelope ||
      !Number.isSafeInteger(envelope.id) ||
      envelope.sender !== this.session.connections.get(id) ||
      envelope.receiver !== this.session.local.connectionId
    )
      return;
    if (this.session.extension?.receive(id, envelope.data)) return;
    if (this.receiveLinkControl(id, envelope.data)) return;
    const seen = this.received.get(id) ?? new Set<number>();
    if (seen.has(envelope.id)) return;
    seen.add(envelope.id);
    if (seen.size > 1000) seen.delete(seen.values().next().value!);
    this.received.set(id, seen);
    this.session.callbacks.message(id, envelope.data);
  }
  private receiveLinkControl(id: string, data: unknown): boolean {
    if (!data || typeof data !== "object") return false;
    const signal = data as { type?: string; probeId?: number };
    switch (signal.type) {
      case "linkBye":
        // Drain before WebKit's lagging readyState lets another probe hit the dead channel.
        this.links.get(id)?.gate.drain();
        return true;
      case "linkPong":
        if (Number.isSafeInteger(signal.probeId))
          this.links
            .get(id)
            ?.health.acknowledge(signal.probeId!, this.session.deps.now());
        return true;
      case "linkProbe":
        if (Number.isSafeInteger(signal.probeId))
          this.deferLinkPong(id, signal.probeId!);
        return true;
      default:
        return false;
    }
  }
  private deferLinkPong(id: string, probeId: number): void {
    // WebKit posts the closing state change after onmessage. Defer one
    // macrotask so readyState and the gate can reject the stale send.
    const link = this.links.get(id);
    if (link)
      this.defer(() => {
        if (isCurrentLinkCallback(this.links.get(id), link))
          this.sendDirectProbe(id, { type: "linkPong", probeId });
      });
  }
  /** Reliable, ordered: room control, snapshots and hellos. A permitted send means queued in the browser, never applied by the peer. */
  send(
    id: string,
    data: unknown,
    bufferLimit = GAMEPLAY_BUFFER_LIMIT,
  ): boolean {
    if (this.session.stopped || !this.session.connections.has(id)) return false;
    const envelope = {
      id: ++this.seq,
      data,
      sender: this.session.local.connectionId,
      receiver: this.session.connections.get(id)!,
    };
    const link = this.links.get(id);
    if (
      link?.gate.permits(link.game, bufferLimit) &&
      link.pc.connectionState === "connected" &&
      link.health.direct(this.session.deps.now())
    ) {
      try {
        const text = JSON.stringify(envelope);
        link.game!.send(text);
        this.session.local.sentBytes += text.length;
        return true;
      } catch {
        // The gate check and this send run in one synchronous turn, so the channel cannot close in
        // between. What throws is `JSON.stringify` on data it cannot serialise (a cycle, a BigInt) or
        // the channel refusing the message (over the peer's maximum message size, or a full send
        // buffer). Both are swallowed here and reported unsent, as below; neither reaches the caller.
      }
    }
    return false;
  }
  /** Unordered, unreliable: the per-tick packet. Skipped rather than queued when the channel is backed up. */
  sendFast(id: string, bytes: Uint8Array): boolean {
    if (
      this.session.stopped ||
      !this.session.connections.has(id) ||
      bytes.byteLength > this.session.maxFastBytes
    )
      return false;
    const link = this.links.get(id);
    // WebKit keeps a channel "open" for a task hop after its transport died and reports the send as a page error, so the
    // connection state is checked as well as the channel state.
    if (
      !link ||
      link.gate.draining ||
      link.pc.connectionState !== "connected" ||
      link.input?.readyState !== "open" ||
      link.input.bufferedAmount >= FAST_BUFFER_LIMIT
    )
      return false;
    try {
      link.input.send(bytes as Uint8Array<ArrayBuffer>);
      this.session.local.sentBytes += bytes.byteLength;
      return true;
    } catch {
      return false;
    }
  }
  linked(id: string): boolean {
    const link = this.links.get(id);
    return (
      !!link &&
      !link.gate.draining &&
      link.game?.readyState === "open" &&
      link.health.direct(this.session.deps.now())
    );
  }
  sendDirectProbe(id: string, data: unknown): boolean {
    const link = this.links.get(id);
    if (!link?.gate.permits(link.game, PROBE_BUFFER_LIMIT)) return false;
    try {
      link.game!.send(
        JSON.stringify({
          id: ++this.seq,
          data,
          sender: this.session.local.connectionId,
          receiver: this.session.connections.get(id),
        }),
      );
      return true;
    } catch {
      return false;
    }
  }
  sendExtensionStatus(id: string): void {
    if (this.session.extension)
      this.sendDirectProbe(id, this.session.extension.status());
  }
}
