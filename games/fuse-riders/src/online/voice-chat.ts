import { el as element } from "fuse-ui";
import {
  VoiceSession,
  readVoiceState,
  type VoiceState,
} from "./voice-session.js";
import { VoiceControls } from "./voice-controls.js";
import { VoiceLevels, type VoiceMeter } from "./voice-levels.js";

interface PeerVoice {
  pc: RTCPeerConnection;
  state?: VoiceState;
  audio: HTMLAudioElement;
  track?: MediaStreamTrack;
  transceiver?: RTCRtpTransceiver;
  detach?: () => void;
  meter?: VoiceMeter;
  muted: boolean;
  speaking: boolean;
  blocked: boolean;
  failed: boolean;
}
/** Optional per-device media. No voice state is recorded in the game log or checkpoints. */
export class VoiceChat {
  readonly session: VoiceSession<MediaStreamTrack>;
  private readonly panel = new VoiceControls();
  readonly controls = this.panel.controls;
  readonly button = this.panel.button;
  private peers = new Map<string, PeerVoice>();
  private silenced = new Set<string>();
  private names = new Map<string, string>();
  private readonly levels = new VoiceLevels();
  private poll: ReturnType<typeof setInterval>;
  private volume = 1;
  private localId = "";
  private localMeter?: VoiceMeter;
  private localTrack?: MediaStreamTrack;
  private speaking = false;
  private onChange: () => void = () => {};
  private deviceChange = () => {
    void this.panel.refreshDevices(this.session);
  };
  constructor() {
    this.session = new VoiceSession(
      async (deviceId) => {
        if (!navigator.mediaDevices?.getUserMedia)
          throw new Error("Microphone requires HTTPS");
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          },
          video: false,
        });
        const track = stream.getAudioTracks()[0];
        if (!track) {
          stream.getTracks().forEach((t) => t.stop());
          throw new Error("No microphone");
        }
        return track;
      },
      () => {
        this.render();
        void this.panel.refreshDevices(this.session);
      },
    );
    this.panel.bind(
      this.session,
      () => this.unlock(),
      (volume) => {
        this.volume = volume;
        this.render();
      },
    );
    navigator.mediaDevices?.addEventListener("devicechange", this.deviceChange);
    this.poll = setInterval(() => this.measure(), 150);
    this.render();
    void this.panel.refreshDevices(this.session);
  }
  setChanged(callback: () => void): void {
    this.onChange = callback;
  }
  setRoster(
    id: string,
    players: ReadonlyArray<{ id: string; name: string }>,
  ): void {
    this.localId = id;
    this.names = new Map(players.map((p) => [p.id, p.name]));
    this.renderParticipants();
  }
  indicator(id: string): string {
    const local = id === this.localId;
    const peer = local ? undefined : this.peers.get(id);
    const state = local ? this.session.state : peer?.state;
    if (!state || state === "off") return "";
    if (peer?.muted) return "SILENCED";
    if (state === "muted") return "MIC OFF";
    const speaking = local ? this.speaking : peer?.speaking;
    return speaking ? "SPEAKING" : "MIC ON";
  }
  get state(): VoiceState {
    return this.session.state;
  }
  status(): unknown {
    return { type: "voice", version: 1, state: this.state };
  }
  receive(id: string, data: unknown): boolean {
    if (
      !data ||
      typeof data !== "object" ||
      Reflect.get(data, "type") !== "voice"
    )
      return false;
    const state = readVoiceState(data),
      peer = this.peers.get(id);
    if (peer && state && peer.state !== state) {
      peer.state = state;
      this.render();
    }
    return true;
  }
  /** Only the offerer creates the audio m-line; the answerer adopts it after setRemoteDescription. */
  attach(id: string, pc: RTCPeerConnection, offerer: boolean): void {
    this.drop(id);
    const audio = element("audio");
    audio.dataset.voicePeer = id;
    audio.autoplay = false;
    audio.muted = true;
    audio.hidden = true;
    document.body.append(audio);
    const peer: PeerVoice = {
      pc,
      audio,
      muted: this.silenced.has(id),
      speaking: false,
      blocked: false,
      failed: false,
    };
    this.peers.set(id, peer);
    pc.addEventListener("track", (event) => {
      if (this.peers.get(id) !== peer || event.track.kind !== "audio") return;
      peer.track = event.track;
      audio.srcObject = new MediaStream([event.track]);
      this.levels.disconnect(peer.meter);
      peer.meter = this.levels.connect(event.track);
      this.render();
    });
    if (offerer) {
      try {
        this.bind(peer, pc.addTransceiver("audio", { direction: "sendrecv" }));
      } catch {
        peer.failed = true;
        this.render();
      }
    }
  }
  answer(id: string): void {
    const peer = this.peers.get(id);
    if (!peer || peer.transceiver) return;
    const transceiver = peer.pc
      .getTransceivers()
      .find((t) => t.receiver.track.kind === "audio");
    if (transceiver) {
      try {
        transceiver.direction = "sendrecv";
        this.bind(peer, transceiver);
      } catch {
        peer.failed = true;
        this.render();
      }
    }
  }
  private bind(peer: PeerVoice, transceiver: RTCRtpTransceiver): void {
    peer.transceiver = transceiver;
    peer.detach = this.session.addSender(transceiver.sender, () => {
      peer.failed = true;
      this.render();
    });
  }
  drop(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.detach?.();
    peer.audio.pause();
    peer.audio.srcObject = null;
    peer.audio.remove();
    this.levels.disconnect(peer.meter);
    this.peers.delete(id);
    this.render();
  }
  reset(): void {
    for (const id of this.peers.keys()) this.drop(id);
  }
  close(): void {
    this.session.close();
    this.reset();
    this.silenced.clear();
    clearInterval(this.poll);
    navigator.mediaDevices?.removeEventListener(
      "devicechange",
      this.deviceChange,
    );
    this.levels.disconnect(this.localMeter);
    this.localMeter = undefined;
    this.levels.close();
  }
  private unlock(): void {
    if (this.session.closed) return;
    this.levels.resume();
    for (const peer of this.peers.values()) {
      peer.blocked = false;
      if (this.session.joined) this.play(peer);
      if (peer.track && !peer.meter)
        peer.meter = this.levels.connect(peer.track);
    }
  }
  private play(peer: PeerVoice): void {
    if (!peer.audio.srcObject || peer.blocked || !peer.audio.paused) return;
    void peer.audio.play().catch(() => {
      if (this.session.joined && [...this.peers.values()].includes(peer)) {
        peer.blocked = true;
        this.render();
      }
    });
  }
  private syncAudio(s: VoiceSession<MediaStreamTrack>) {
    for (const peer of this.peers.values()) {
      peer.audio.volume = this.volume;
      peer.audio.muted =
        !s.joined || s.deafened || peer.muted || peer.state !== "live";
      if (s.joined) this.play(peer);
      else peer.audio.pause();
    }
    this.panel.retry.hidden =
      !s.joined || ![...this.peers.values()].some((p) => p.blocked);
    if (this.localTrack !== s.track) {
      this.levels.disconnect(this.localMeter);
      this.localTrack = s.track;
      this.localMeter = s.track ? this.levels.connect(s.track) : undefined;
    }
  }
  private render(): void {
    const s = this.session;
    if (!s) return;
    this.panel.render(s);
    this.syncAudio(s);
    this.renderParticipants();
    this.onChange();
  }
  private addParticipant(id: string, peer: PeerVoice) {
    const row = element("div");
    row.dataset.peer = id;
    const name = element("span"),
      mute = element("button");
    mute.onclick = () => {
      peer.muted = !peer.muted;
      if (peer.muted) {
        this.silenced.add(id);
        if (this.silenced.size > 32)
          this.silenced.delete(this.silenced.values().next().value!);
      } else this.silenced.delete(id);
      this.render();
    };
    row.append(name, mute);
    this.panel.participants.append(row);
    return row;
  }
  private renderParticipants(): void {
    // Keep focused participant buttons stable while levels and game snapshots update.
    for (const child of [...this.panel.participants.children])
      if (!this.peers.has((child as HTMLElement).dataset.peer!)) child.remove();
    for (const [id, peer] of this.peers) {
      const row =
        ([...this.panel.participants.children].find(
          (e) => (e as HTMLElement).dataset.peer === id,
        ) as HTMLElement | undefined) ?? this.addParticipant(id, peer);
      row.firstElementChild!.textContent = `${this.names.get(id) ?? "Room device"} · ${peer.failed ? "voice unavailable" : this.indicator(id) || (peer.state === "off" ? "voice off" : "connecting voice")}`;
      const mute = row.lastElementChild as HTMLButtonElement;
      mute.textContent = peer.muted ? "UNSILENCE" : "SILENCE";
      mute.setAttribute(
        "aria-label",
        `${peer.muted ? "Unsilence" : "Silence"} ${this.names.get(id) ?? "room device"}`,
      );
      mute.setAttribute("aria-pressed", String(peer.muted));
    }
  }
  private measure(): void {
    const local =
      this.session.state === "live" && this.levels.active(this.localMeter);
    let changed = local !== this.speaking;
    this.speaking = local;
    for (const peer of this.peers.values()) {
      const speaking =
        this.session.joined &&
        !this.session.deafened &&
        !peer.muted &&
        peer.state === "live" &&
        this.levels.active(peer.meter);
      changed ||= speaking !== peer.speaking;
      peer.speaking = speaking;
    }
    if (changed) {
      this.renderParticipants();
      this.onChange();
    }
  }
}
