import type { Page } from "playwright";
import { smokeTimeout } from "../smoke-timeout.js";
export interface Capture {
  pcs: RTCPeerConnection[];
  tracks: MediaStreamTrack[];
  requests: number;
  deny: boolean;
}
export async function instrument(page: Page, errors: string[]) {
  page.on("console", (message) => {
    if (message.text().includes("CAPTURE FAILURE")) console.log(message.text());
  });
  page.setDefaultTimeout(smokeTimeout(30000));
  page.setDefaultNavigationTimeout(smokeTimeout(30000));
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error("PAGE ERROR", error.message);
  });
  await page.addInitScript(() => {
    const capture: Capture = { pcs: [], tracks: [], requests: 0, deny: false };
    Reflect.set(window, "__voiceTest", capture);
    const Native = RTCPeerConnection;
    window.RTCPeerConnection = class extends Native {
      constructor(config?: RTCConfiguration) {
        super(config);
        capture.pcs.push(this);
      }
    };
    const get = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      ++capture.requests;
      if (capture.deny)
        throw new DOMException("Injected permission denial", "NotAllowedError");
      try {
        const stream = await get(constraints);
        capture.tracks.push(...stream.getTracks());
        return stream;
      } catch (error) {
        console.error("CAPTURE FAILURE", String(error));
        throw error;
      }
    };
  });
}
export const data = (page: Page) =>
  page.evaluate(() => {
    const capture = Reflect.get(window, "__voiceTest") as Capture;
    return {
      requests: capture.requests,
      tracks: capture.tracks.map((t) => ({
        state: t.readyState,
        enabled: t.enabled,
      })),
      live: capture.pcs.filter((p) => p.connectionState === "connected").length,
      total: capture.pcs.length,
    };
  });
export const audioReceived = (page: Page, count = 1, peer?: string) =>
  page.waitForFunction(
    async ({ count, peer }) => {
      const capture = Reflect.get(window, "__voiceTest") as Capture;
      let heard = 0;
      const audio = [
        ...document.querySelectorAll<HTMLAudioElement>(
          "audio[data-voice-peer]",
        ),
      ].find((a) => a.dataset.voicePeer === peer);
      const track = (
        audio?.srcObject as MediaStream | null
      )?.getAudioTracks()[0];
      for (const pc of capture.pcs.filter(
        (p) =>
          p.connectionState === "connected" &&
          (!peer || p.getReceivers().some((r) => r.track === track)),
      )) {
        const stats = await pc.getStats();
        let has = false;
        stats.forEach((s) => {
          if (
            s.type === "inbound-rtp" &&
            s.kind === "audio" &&
            s.bytesReceived > 0 &&
            s.totalAudioEnergy > 0.001
          )
            has = true;
        });
        if (has) ++heard;
      }
      return heard >= count;
    },
    { count, peer },
    { timeout: smokeTimeout(30000) },
  );
