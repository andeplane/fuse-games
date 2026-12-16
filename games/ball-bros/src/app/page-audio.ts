import { Audio } from "./audio.js";
import { createRadio } from "./radio.js";
import type { Store } from "./session.js";

export function createPageAudio(store: Store) {
  const muted = new URLSearchParams(location.search).has("mute");
  const soundKey = "ball-bros-sound";
  let soundEnabled = !muted && store.getItem(soundKey) !== "off";
  let activeAudio: Audio | undefined;
  let activeRadio: ReturnType<typeof createRadio> | undefined;
  const sound = {
    forcedMute: muted,
    enabled: () => soundEnabled,
    setEnabled(on: boolean) {
      if (muted) return;
      soundEnabled = on;
      store.setItem(soundKey, on ? "on" : "off");
      if (activeAudio) {
        activeAudio.setMuted(!on);
      }
      activeRadio?.setMuted(!on);
    },
  };
  function currentRadio(enabled: boolean) {
    const radio = (activeRadio ??= createRadio(
      document,
      import.meta.env.BASE_URL,
      new window.Audio(),
      { store, preview: muted, playOnUnlock: true },
    ));
    radio.setMuted(!soundEnabled);
    radio.enable(enabled);
    return radio;
  }
  return {
    sound,
    muted,
    currentRadio,
    reset() {
      activeAudio = undefined;
    },
    createEffects() {
      return (activeAudio = new Audio(!soundEnabled));
    },
    unlock() {
      activeRadio?.unlock();
    },
    dispose() {
      activeRadio?.destroy();
      activeRadio = undefined;
    },
  };
}
