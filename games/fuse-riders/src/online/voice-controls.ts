import { el as element } from "fuse-ui";
import type { VoiceSession } from "./voice-session.js";

export class VoiceControls {
  readonly controls = element("section");
  readonly button = element("button", "VOICE");
  readonly join = element("button", "JOIN VOICE");
  readonly listen = element("button", "LISTEN ONLY");
  readonly mute = element("button", "UNMUTE MIC");
  readonly deafen = element("button", "DEAFEN");
  readonly leave = element("button", "LEAVE VOICE");
  readonly retry = element("button", "ENABLE VOICE AUDIO");
  readonly devices = element("select");
  readonly note = element("p");
  readonly participants = element("div");
  bind(
    session: VoiceSession<MediaStreamTrack>,
    unlock: () => void,
    setVolume: (volume: number) => void,
  ) {
    this.controls.className = "voice-settings";
    this.controls.setAttribute("aria-label", "Voice chat");
    this.button.className = "voice-toggle";
    this.button.title = "Open voice chat controls";
    const actions = element("div");
    actions.className = "voice-actions";
    actions.append(
      this.join,
      this.listen,
      this.mute,
      this.deafen,
      this.leave,
      this.retry,
    );
    const label = element("label", "Microphone");
    label.append(this.devices);
    this.devices.setAttribute("aria-label", "Microphone");
    const volumeLabel = element("label", "Voice volume"),
      volume = element("input");
    volume.type = "range";
    volume.min = "0";
    volume.max = "100";
    volume.value = "100";
    volume.setAttribute("aria-label", "Voice volume");
    volume.oninput = () => {
      setVolume(Number(volume.value) / 100);
    };
    volumeLabel.append(volume);
    this.note.setAttribute("role", "status");
    this.participants.className = "voice-participants";
    this.controls.append(
      element("h3", "VOICE CHAT"),
      element(
        "p",
        "Voice is off until you join. On a shared TV, use one device for voice or headphones to avoid echo.",
      ),
      actions,
      label,
      volumeLabel,
      this.note,
      this.participants,
    );
    this.join.onclick = () => {
      unlock();
      void session.microphone(this.devices.value);
    };
    this.listen.onclick = () => {
      unlock();
      session.listen();
    };
    this.mute.onclick = () => {
      unlock();
      if (session.pending || session.state === "live") session.setMuted(true);
      else if (session.track) session.setMuted(false);
      else void session.microphone(this.devices.value);
    };
    this.deafen.onclick = () => {
      unlock();
      session.setDeafened(!session.deafened);
    };
    this.leave.onclick = () => session.leave();
    this.retry.onclick = () => unlock();
    this.devices.onchange = () => {
      if (session.joined && session.track) {
        void session.microphone(this.devices.value, true);
      }
    };
  }
  private deviceRequest = 0;
  async refreshDevices(session: VoiceSession<MediaStreamTrack>): Promise<void> {
    if (session.closed || !navigator.mediaDevices?.enumerateDevices) return;
    const request = ++this.deviceRequest;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (request !== this.deviceRequest || session.closed) return;
      const selected = this.devices.value; // Empty string deliberately selects System default.
      const options = [
        new Option("System default", ""),
        ...devices
          .filter(
            (d) =>
              d.kind === "audioinput" && d.deviceId && d.deviceId !== "default",
          )
          .map(
            (d, i) => new Option(d.label || `Microphone ${i + 1}`, d.deviceId),
          ),
      ];
      this.devices.replaceChildren(...options);
      this.devices.value = options.some((o) => o.value === selected)
        ? selected
        : "";
    } catch {
      /* Permission denial must not affect gameplay. */
    }
  }
  private sessionNote(s: VoiceSession<MediaStreamTrack>) {
    if (s.closed) return "Voice closed.";
    if (!navigator.mediaDevices?.getUserMedia)
      return "Microphone access requires HTTPS or localhost. You can still try listen-only.";
    if (s.error) return s.error;
    if (s.pending) return "Waiting for microphone permission…";
    if (s.deafened) return "Voice and microphone silenced.";
    return s.joined
      ? "Voice enabled on this device."
      : "Join with your microphone or listen only.";
  }
  render(s: VoiceSession<MediaStreamTrack>) {
    this.button.textContent = s.joined
      ? s.deafened
        ? "VOICE DEAFENED"
        : s.state === "live"
          ? "MIC ON"
          : "MIC OFF"
      : "VOICE";
    this.button.disabled = s.closed;
    this.join.hidden = this.listen.hidden = s.joined;
    this.mute.hidden = this.deafen.hidden = this.leave.hidden = !s.joined;
    this.mute.textContent = s.pending
      ? "CANCEL MIC"
      : s.state === "live"
        ? "MUTE MIC"
        : "UNMUTE MIC";
    this.mute.disabled = s.deafened;
    this.deafen.textContent = s.deafened ? "UNDEAFEN" : "DEAFEN";
    this.deafen.setAttribute("aria-pressed", String(s.deafened));
    this.devices.disabled = s.pending || s.closed;
    for (const button of [this.join, this.listen, this.leave, this.deafen])
      button.disabled = s.closed;
    this.join.disabled ||= !navigator.mediaDevices?.getUserMedia;
    this.note.textContent = this.sessionNote(s);
  }
}
