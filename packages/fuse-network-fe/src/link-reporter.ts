import type { LinkReportFrame } from "fuse-network-protocol";
import { explainLink, type LinkDiagnostic } from "./link-diagnostics.js";
import { initiator, SOCKET_OPEN, type PeerSession } from "./peer-session.js";
import type { Link } from "./peer-mesh.js";

/** Emits synchronous reports for recovery, with asynchronous detail only on demand. */
export class LinkReporter {
  private reportAt = -Infinity;
  constructor(
    private readonly session: PeerSession,
    private readonly links: ReadonlyMap<string, Link>,
  ) {}
  reset(): void {
    this.reportAt = -Infinity;
  }

  report(now: number): void {
    // Uses synchronous summaries: a hung getStats must never block operational reports or link recovery.
    if (
      now >= this.reportAt &&
      this.session.socket?.readyState === SOCKET_OPEN &&
      this.session.socket.bufferedAmount <= 256000 &&
      this.session.local.id
    ) {
      const report: LinkReportFrame = {
        type: "link-report",
        version: 1,
        hidden: this.session.deps.hidden(),
        links: [...this.links].map(([id, link]) => {
          const d = this.summary(id, link, now);
          return {
            peerId: id,
            connectionId: this.session.connections.get(id)!,
            offerer: initiator(this.session.local, id),
            healthy: d.healthy,
            ageMs: Math.round(d.ageMs),
            ice: d.ice,
            connection: d.connection,
            gathering: d.gathering,
            signaling: d.signaling,
            channel: d.channel,
            local: { ...d.local } as Record<string, number>,
            remote: { ...d.remote } as Record<string, number>,
            signalling: { ...d.signalling },
            attempts: d.restarts.attempts,
          };
        }),
      };
      this.reportAt =
        now +
        (report.links.length > 0 && report.links.every((link) => link.healthy)
          ? 60000
          : 10000);
      try {
        this.session.socket.send(JSON.stringify(report));
      } catch {
        /* Best effort, bounded by reportAt. */
      }
    }
  }

  private summary(id: string, link: Link, now: number): LinkDiagnostic {
    return {
      peer: id === this.session.local.hostId ? "host" : "guest",
      offerer: initiator(this.session.local, id),
      local: link.local,
      remote: link.remoteTypes,
      gathering: link.pc.iceGatheringState,
      ice: link.pc.iceConnectionState,
      connection: link.pc.connectionState,
      signaling: link.pc.signalingState,
      channel: link.gate.draining
        ? "drained"
        : `${link.game?.readyState ?? "none"}/${link.input?.readyState ?? "none"}`,
      sctp: link.pc.sctp?.state,
      signalling: { ...link.remote.counts, ...link.counts },
      restarts: {
        attempts: link.restart.attempts,
        max: link.restart.max,
        exhausted: link.restart.exhausted,
      },
      healthy: link.health.direct(now),
      ageMs: now - link.createdAt,
      lastFailure: link.lastFailure,
    };
  }
  /** Why the link to `id` is not carrying gameplay, for header status; redacted. */
  explain(id: string): string {
    if (this.session.socket?.readyState !== SOCKET_OPEN)
      return "room service connection down — reconnecting";
    if (!this.session.local.hostId) return "waiting for room admission";
    const link = this.links.get(id);
    if (!link)
      return this.session.connections.has(id)
        ? initiator(this.session.local, id)
          ? "offer not sent yet — waiting for the room service"
          : "no offer received yet — signalling has not delivered the offer"
        : this.session.copy.hostAbsent;
    return explainLink(this.summary(id, link, this.session.deps.now()));
  }
  /** Redacted per-link diagnostics including the selected candidate pair from getStats. */
  async diagnostics(): Promise<{
    links: LinkDiagnostic[];
    ice: { servers: number; source: string };
    socket: string;
  }> {
    const links: LinkDiagnostic[] = [];
    const now = this.session.deps.now();
    for (const [id, link] of this.links) {
      const summary = this.summary(id, link, now);
      try {
        const report = await link.pc.getStats();
        report.forEach((stat) => {
          if (stat.type === "transport" && typeof stat.dtlsState === "string")
            summary.dtls = stat.dtlsState;
          if (
            stat.type === "candidate-pair" &&
            (stat.nominated || stat.state === "succeeded") &&
            !summary.selected
          ) {
            const local = report.get(stat.localCandidateId),
              remote = report.get(stat.remoteCandidateId);
            summary.selected = {
              local: local?.candidateType ?? "?",
              remote: remote?.candidateType ?? "?",
              protocol: local?.protocol ?? "?",
            };
          }
        });
      } catch {
        // Diagnostics only: a closed connection rejects getStats, and the summary stands without a selected pair.
      }
      links.push(summary);
    }
    const socketStates = ["connecting", "open", "closing", "closed"];
    return {
      links,
      ice: {
        servers: this.session.ice.servers.length,
        source: this.session.ice.source,
      },
      socket: socketStates[this.session.socket?.readyState ?? 3] ?? "closed",
    };
  }
  async stats(): Promise<{
    direct: number;
    relayed: number;
    buffered: number;
  }> {
    let direct = 0,
      relayed = 0,
      buffered = this.session.socket?.bufferedAmount ?? 0;
    for (const link of this.links.values()) {
      buffered +=
        (link.game?.bufferedAmount ?? 0) + (link.input?.bufferedAmount ?? 0);
      if (link.game?.readyState !== "open") continue;
      const report = await link.pc.getStats();
      let usesRelay = false;
      report.forEach((stat) => {
        if (stat.type === "candidate-pair" && stat.state === "succeeded") {
          const local = report.get(stat.localCandidateId);
          const remote = report.get(stat.remoteCandidateId);
          if (
            local?.candidateType === "relay" ||
            remote?.candidateType === "relay"
          )
            usesRelay = true;
        }
      });
      if (usesRelay) relayed++;
      else direct++;
    }
    return { direct, relayed, buffered };
  }
}
