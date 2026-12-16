import { GunImpacts } from "../render/phaser/gun-impacts.js";
import type { ServerMessage } from "../shared/protocol.js";
import { showsRoundResult } from "./arena-announcer.js";
type Snapshot = Extract<ServerMessage, { type: "snapshot" }>;
type EventMessage = Extract<ServerMessage, { type: "event" }>;
const MAX_RECENT_CUES = 100;
/** Deduplicate effect cues across snapshots and the event stream. Ignore events that preceded this connection or have already sounded. */
export class RoomAudioCues {
  private gunImpacts = new GunImpacts();
  private armedGuns = new Map<string, boolean>();
  private scope = "";
  private matchId = "";
  private round = -1;
  private baselineTick = 0;
  private latestTick = 0;
  private seen = new Set<string>();
  /** The match ended in this scope and its sting is waiting for the screen to name the match winner. */
  private stingFor = "";
  constructor(
    private readonly cue: (type: string, identity?: number) => void,
  ) {}
  reset() {
    this.scope = "";
    this.gunImpacts.reset();
    this.armedGuns.clear();
    this.seen.clear();
    this.stingFor = "";
  }
  private weapons(message: Snapshot) {
    for (const player of message.state.players)
      if (player.gunArmed && this.armedGuns.get(player.id) === false)
        this.cue("gun-armed");
    this.armedGuns = new Map(
      message.state.players.map((player) => [player.id, !!player.gunArmed]),
    );
    const impactKinds = new Set(
      this.gunImpacts
        .accept(
          { ...message.state, tick: message.tick, round: message.round },
          message.matchId,
        )
        .fresh.map((impact) => impact.kind),
    );
    for (const kind of impactKinds) this.cue(`gun-${kind}`);
  }
  private matchResult(message: Snapshot, scope: string) {
    // The final pause opens on the round's own result; the match sting belongs to the card that names the match winner.
    if (
      this.stingFor === scope &&
      !showsRoundResult({
        phase: message.state.phase,
        tick: message.tick,
        phaseEndsAtTick: message.state.phaseEndsAtTick,
      })
    ) {
      this.stingFor = "";
      this.cue("matchEnded");
    }
  }
  snapshot(message: Snapshot) {
    const scope = `${message.matchId}:${message.round}`;
    if (message.matchId === this.matchId && message.round < this.round)
      return false;
    this.matchId = message.matchId;
    this.round = message.round;
    if (scope !== this.scope) {
      this.armedGuns.clear();
      this.scope = scope;
      this.baselineTick = message.tick;
      this.seen.clear();
      this.stingFor = "";
    } else if (message.tick < this.latestTick) return false;
    this.weapons(message);
    this.latestTick = message.tick;
    this.matchResult(message, scope);
    return true;
  }
  private firstCue(key: string) {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > MAX_RECENT_CUES)
      this.seen.delete(this.seen.values().next().value!);
    return true;
  }
  event(message: EventMessage) {
    const scope = `${message.matchId}:${message.round}`;
    if (
      scope !== this.scope ||
      message.tick <= this.baselineTick ||
      message.tick < this.latestTick - 2
    )
      return;
    const { event } = message;
    const shot = event.type === "bombPlaced" && event.gun ? event : undefined;
    const key = `${message.tick}:${event.type}${shot ? `:${shot.playerId}` : ""}`;
    if (!this.firstCue(key)) return;
    if (message.event.type === "matchEnded") {
      this.stingFor = scope;
      return;
    }
    if (shot) this.cue("cannon", shot.bombId);
    else this.cue(event.type, 0);
  }
}
