import type { Page } from "playwright";

const SAMPLE_RATE = 22_050;
const DURATION_SECONDS = 8;
const PCM_HEADER_BYTES = 44;
const SAMPLE_BYTES = 2;
const MAX_SAMPLE = 32767;
const BEAT_SECONDS = 0.5;
const DECAY_PER_SECOND = 45;

/** Eight seconds of quiet tones and evenly spaced pulses; no external music or user recording. */
function syntheticWav(): Buffer {
  const samples = SAMPLE_RATE * DURATION_SECONDS;
  const wav = Buffer.alloc(PCM_HEADER_BYTES + samples * SAMPLE_BYTES);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * SAMPLE_BYTES, 28);
  wav.writeUInt16LE(SAMPLE_BYTES, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * SAMPLE_BYTES, 40);
  for (let i = 0; i < samples; i++) {
    const time = i / SAMPLE_RATE;
    const pulse = Math.exp(-(time % BEAT_SECONDS) * DECAY_PER_SECOND);
    wav.writeInt16LE(
      Math.round(
        (Math.sin(time * Math.PI * 440) * 0.03 +
          Math.sin(time * Math.PI * 1320) * pulse * 0.1) *
          MAX_SAMPLE,
      ),
      PCM_HEADER_BYTES + i * SAMPLE_BYTES,
    );
  }
  return wav;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

export async function prepareLab(page: Page) {
  await page.addInitScript("window.__name = value => value");
  // Observe native worker shutdown without replacing its execution or messaging.
  await page.addInitScript(() => {
    const terminate = Worker.prototype.terminate;
    Worker.prototype.terminate = function () {
      const node = document.documentElement;
      node.dataset.labTerminated = String(
        Number(node.dataset.labTerminated ?? 0) + 1,
      );
      terminate.call(this);
    };
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const wav = syntheticWav();
  const uploads: unknown[] = [];
  const releaseAudio = deferred<void>();
  const rhythmScript = deferred<void>();
  const releaseRhythm = deferred<void>();
  let holdFirstAudio = true;
  let holdRhythm = true;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (/\.(mp3|m4a|ogg|wav)$/i.test(url.pathname)) {
      if (holdFirstAudio) {
        holdFirstAudio = false;
        await releaseAudio.promise;
        await route.abort().catch(() => {});
        return;
      }
      await route.fulfill({ contentType: "audio/wav", body: wav });
    } else if (holdRhythm && url.pathname.includes("rhythm-worker")) {
      holdRhythm = false;
      rhythmScript.resolve();
      await releaseRhythm.promise;
      await route.abort().catch(() => {});
    } else if (url.pathname.endsWith("/__chart-lab/notes")) {
      const saving = route.request().method() === "POST";
      if (saving) uploads.push(route.request().postDataJSON());
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(
          saving
            ? { dir: "isolated smoke storage" }
            : { version: 1, notes: [] },
        ),
      });
    } else await route.continue();
  });
  return { errors, uploads, releaseAudio, rhythmScript, releaseRhythm };
}
