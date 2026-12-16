import { isCurrentLinkCallback } from "./link-callback.js";
import { LinkHealth } from "./link-health.js";
import { LinkSendGate } from "./link-send-gate.js";
import { candidateType, sameCertificate } from "./ice-signal.js";
import { RemoteSignal } from "./remote-signal.js";
import { LocalSignal } from "./local-signal.js";
import { LinkRestartPolicy } from "./link-restart.js";
import { PeerChannels } from "./peer-channels.js";
import { LinkReporter } from "./link-reporter.js";
import { initiator, SOCKET_OPEN, type PeerSession } from "./peer-session.js";

export interface Link {
  pc: RTCPeerConnection;
  game?: RTCDataChannel;
  input?: RTCDataChannel;
  remote: RemoteSignal;
  outbound: LocalSignal;
  health: LinkHealth;
  gate: LinkSendGate;
  restart: LinkRestartPolicy;
  createdAt: number;
  local: Partial<Record<string, number>>;
  remoteTypes: Partial<Record<string, number>>;
  counts: {
    offersOut: number;
    offersIn: number;
    answersOut: number;
    answersIn: number;
    candidatesOut: number;
    relayFailed: number;
  };
  lastFailure?: string;
}
const RESTART_ATTEMPTS = 4;
const LINK_BYE_GRACE_MS = 150;

/** Own the direct peer connections, which may outlive a single room socket. */
export class PeerMesh {
  private readonly links = new Map<string, Link>();
  private extensionSentAt = -Infinity;
  readonly channels: PeerChannels;
  readonly reports: LinkReporter;

  constructor(private readonly session: PeerSession) {
    this.channels = new PeerChannels(session, this.links);
    this.reports = new LinkReporter(session, this.links);
  }

  allDown(): boolean {
    return (
      this.links.size > 0 &&
      ![...this.links.keys()].some((id) => this.channels.linked(id))
    );
  }
  reset(): void {
    for (const link of this.links.values()) link.pc.close();
    this.links.clear();
  }
  farewell(): boolean {
    const sent = [...this.links.keys()].filter((id) =>
      this.channels.sendDirectProbe(id, { type: "linkBye" }),
    );
    return sent.length > 0;
  }
  close(grace: boolean): void {
    const connections = [...this.links.values()].map((link) => link.pc);
    this.links.clear();
    const closeAll = () => {
      for (const pc of connections) pc.close();
    };
    if (grace) this.session.deps.delay(closeAll, LINK_BYE_GRACE_MS);
    else closeAll();
  }

  drop(id: string): void {
    const link = this.links.get(id);
    if (!link) return;
    link.gate.drain();
    this.session.extension?.drop(id);
    link.pc.close();
    this.links.delete(id);
    this.channels.forget(id);
    this.session.callbacks.link(id, false);
  }
  private relay(type: string, to: string, data: unknown): boolean {
    if (
      this.session.socket?.readyState !== SOCKET_OPEN ||
      this.session.socket.bufferedAmount > 256000
    )
      return false;
    try {
      this.session.socket.send(
        JSON.stringify({
          type,
          to,
          targetConnectionId: this.session.connections.get(to),
          data,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }
  /** Resolves undefined when the socket epoch changed while waiting for the ICE config: that signal belongs to the old admission. */
  private async link(
    id: string,
    restart?: LinkRestartPolicy,
  ): Promise<Link | undefined> {
    const existing = this.links.get(id);
    if (existing) return existing;
    const socket = this.session.socket;
    const targetConnection = this.session.connections.get(id);
    if (!targetConnection) return undefined;
    const iceServers = await this.session.ice.iceServers();
    if (
      socket !== this.session.socket ||
      this.session.stopped ||
      this.session.connections.get(id) !== targetConnection
    )
      return undefined;
    const concurrent = this.links.get(id);
    if (concurrent) return concurrent;
    const pc = this.session.deps.connection({ iceServers });
    const now = this.session.deps.now();
    const link: Link = {
      pc,
      remote: new RemoteSignal(pc),
      outbound: new LocalSignal(pc, (data) => {
        if (!isCurrentLinkCallback(this.links.get(id), link)) return false;
        const sent = this.relay("signal", id, data);
        if (!sent) link.counts.relayFailed++;
        else if ("candidate" in data) link.counts.candidatesOut++;
        else if (data.description.type === "offer") link.counts.offersOut++;
        else link.counts.answersOut++;
        return sent;
      }),
      health: new LinkHealth(now),
      gate: new LinkSendGate(),
      restart: restart ?? new LinkRestartPolicy(now, RESTART_ATTEMPTS),
      createdAt: now,
      local: {},
      remoteTypes: {},
      counts: {
        offersOut: 0,
        offersIn: 0,
        answersOut: 0,
        answersIn: 0,
        candidatesOut: 0,
        relayFailed: 0,
      },
    };
    this.links.set(id, link);
    this.session.extension?.attach(id, pc, initiator(this.session.local, id));
    this.bindPeerEvents(id, link);
    return link;
  }
  private bindPeerEvents(id: string, link: Link): void {
    const { pc } = link;
    const current = () => isCurrentLinkCallback(this.links.get(id), link);
    pc.onicecandidate = (event) => {
      if (!current() || !event.candidate) return;
      const type = candidateType(event.candidate.candidate);
      link.local[type] = (link.local[type] ?? 0) + 1;
      link.outbound.candidate(event.candidate.toJSON());
    };
    pc.ondatachannel = (event) => {
      if (!current()) {
        event.channel.close();
        return;
      }
      this.channel(id, link, event.channel);
    };
    pc.onconnectionstatechange = () => {
      if (!current()) return;
      if (pc.connectionState === "connected")
        this.session.callbacks.status("Direct peer link connected");
      // "disconnected" may recover through fresh probes; only terminal states drain the link.
      if (pc.connectionState === "failed" || pc.connectionState === "closed")
        this.fail(id, link);
      if (
        pc.connectionState === "failed" ||
        pc.connectionState === "disconnected"
      ) {
        link.health.fail(this.session.deps.now());
        this.session.callbacks.status(
          `Direct connection interrupted — ${this.reports.explain(id)}`,
        );
      }
    };
    pc.oniceconnectionstatechange = () => {
      if (!current()) return;
      if (
        pc.iceConnectionState === "failed" ||
        pc.iceConnectionState === "closed"
      )
        this.fail(id, link);
    };
  }
  private fail(id: string, link: Link): void {
    const was = link.gate.draining;
    link.gate.drain();
    if (!was) this.session.callbacks.link(id, false);
  }
  private channel(id: string, link: Link, channel: RTCDataChannel): void {
    const current = () =>
      isCurrentLinkCallback(this.links.get(id), link) &&
      (link.game === channel || link.input === channel);
    const fast = channel.label === "input";
    const failCurrent = () => {
      if (current()) this.fail(id, link);
    };
    channel.onclosing = failCurrent;
    channel.onclose = failCurrent;
    channel.onerror = (event) => {
      event.preventDefault();
      if (!current()) return;
      this.fail(id, link);
      if (!fast)
        this.session.callbacks.status("Direct connection failed · retrying");
    };
    if (fast) {
      link.input = channel;
      channel.binaryType = "arraybuffer";
      channel.onmessage = (event) => {
        if (!current()) return;
        const data = event.data;
        if (
          !(data instanceof ArrayBuffer) ||
          data.byteLength > this.session.maxFastBytes ||
          data.byteLength === 0
        )
          return;
        this.session.callbacks.fast(id, new Uint8Array(data));
      };
      return;
    }
    link.game = channel;
    channel.onmessage = (event) => {
      if (!current()) return;
      if (typeof event.data !== "string" || event.data.length > 200000) {
        channel.close();
        return;
      }
      try {
        this.channels.receive(id, JSON.parse(event.data));
      } catch {
        // A peer's malformed frame is dropped. Deliberately unchanged here: this also swallows whatever
        // receive() and the message callback throw; narrowing it to the parser belongs to #258.
      }
    };
    channel.onopen = () => {
      if (current()) {
        this.session.callbacks.status("Direct peer link connected");
        this.session.callbacks.link(id, true);
        this.channels.sendExtensionStatus(id);
      }
    };
  }
  /** `force` replaces a drained link with a fresh RTCPeerConnection and gate; the restart budget carries over. */
  async offer(id: string, force = false): Promise<void> {
    const old = this.links.get(id);
    // Repeated roster notifications must not tear down an offer whose channel is still connecting.
    if (!force && old?.game) return;
    if (old && force) {
      this.session.extension?.drop(id);
      old.pc.close();
      this.links.delete(id);
    }
    const link = await this.link(id, force ? old?.restart : undefined);
    if (!link || link.game) return;
    this.channel(id, link, link.pc.createDataChannel("game"));
    this.channel(
      id,
      link,
      link.pc.createDataChannel("input", { ordered: false, maxRetransmits: 0 }),
    );
    await link.outbound.describe(await link.pc.createOffer());
  }
  /** Same RTCPeerConnection, new ICE credentials; the answerer recognises the unchanged DTLS certificate and answers on its existing connection. */
  private async restartIce(id: string, link: Link): Promise<void> {
    const attempt = link.restart.begin(this.session.deps.now());
    try {
      await link.outbound.describe(
        await link.pc.createOffer({ iceRestart: true }),
        () =>
          isCurrentLinkCallback(this.links.get(id), link) &&
          link.restart.complete(attempt),
      );
      if (
        !isCurrentLinkCallback(this.links.get(id), link) ||
        !link.restart.complete(attempt)
      )
        return;
    } catch (error) {
      link.lastFailure = `restart: ${error instanceof Error ? error.name : "error"}`;
      link.restart.complete(attempt);
    }
  }
  async signal(
    id: string,
    data: {
      description?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
    },
  ): Promise<void> {
    const previous = this.links.get(id);
    if (
      data.description?.type === "offer" &&
      previous &&
      !sameCertificate(
        previous.pc.remoteDescription?.sdp,
        data.description.sdp ?? "",
      )
    ) {
      this.drop(id);
    }
    const link = await this.link(id);
    if (!link) return;
    try {
      if (data.description) {
        if (data.description.type === "offer") link.counts.offersIn++;
        else link.counts.answersIn++;
        await link.remote.describe(data.description);
        if (!isCurrentLinkCallback(this.links.get(id), link)) return;
        if (data.description.type === "offer") {
          this.session.extension?.answer(id);
          await link.outbound.describe(await link.pc.createAnswer());
          if (!isCurrentLinkCallback(this.links.get(id), link)) return;
        }
      } else if (data.candidate) {
        const type = candidateType(data.candidate.candidate);
        link.remoteTypes[type] = (link.remoteTypes[type] ?? 0) + 1;
        await link.remote.candidate(data.candidate);
      }
    } catch (error) {
      link.lastFailure = `${data.description ? data.description.type : "candidate"}: ${error instanceof Error ? error.name : "error"}`;
    }
  }

  checkLinks(): void {
    if (this.session.stopped) return;
    const now = this.session.deps.now();
    this.reports.report(now);
    if (this.session.deps.hidden()) return;
    if (now - this.extensionSentAt >= 1000) {
      this.extensionSentAt = now;
      for (const id of this.links.keys()) this.channels.sendExtensionStatus(id);
    }
    for (const [id, link] of this.links) {
      this.channels.sendDirectProbe(id, {
        type: "linkProbe",
        probeId: link.health.probe(now),
      });
      if (link.health.direct(now)) {
        link.restart.healthy(now);
        continue;
      }
      // A down socket cannot carry the restart offer; do not burn the budget on it. Only the initiator restarts.
      if (
        !link.health.shouldRestart(now) ||
        !initiator(this.session.local, id) ||
        this.session.socket?.readyState !== SOCKET_OPEN ||
        !link.restart.due(now)
      )
        continue;
      if (link.gate.draining) {
        // The gate is monotonic: a drained link never sends again, so an in-place ICE restart could not recover it.
        const attempt = link.restart.begin(now);
        void this.offer(id, true)
          .catch((error) => {
            link.lastFailure = `recreate: ${error instanceof Error ? error.name : "error"}`;
          })
          .finally(() => {
            link.restart.complete(attempt);
          });
      } else void this.restartIce(id, link);
    }
  }
}
