import { createHash } from "node:crypto";
import { RoomError } from "fuse-network-be";
import { DEBUG_LIMITS as L } from "./debug-contracts.js";

export const debugUuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    v,
  );
export const integer = (v: unknown): v is number =>
  Number.isSafeInteger(v) && Number(v) >= 0;
export const plain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export function debugAssert(
  condition: unknown,
  status = 400,
  message = "Invalid playtest request",
): asserts condition {
  if (!condition) throw new RoomError(status, message);
}
export const checksum = (bytes: Uint8Array | string): string =>
  createHash("sha256").update(bytes).digest("hex");

function pcmRate(b: Buffer, start: number) {
  debugAssert(
    b.readUInt16LE(start) === 1 &&
      b.readUInt16LE(start + 2) === 1 &&
      b.readUInt16LE(start + 14) === 16 &&
      b.readUInt16LE(start + 12) === 2,
  );
  const sampleRate = b.readUInt32LE(start + 4);
  debugAssert(
    sampleRate >= 8000 &&
      sampleRate <= 96000 &&
      b.readUInt32LE(start + 8) === sampleRate * 2,
  );
  return sampleRate;
}

/** Strict canonical PCM16 mono WAV. No claimed MIME/duration can bypass sample counting. */
export function validateWav(bytes: Uint8Array): {
  durationMs: number;
  sampleRate: number;
} {
  debugAssert(
    bytes.byteLength >= 46 && bytes.byteLength <= L.segmentBytes,
    413,
    "Audio size outside bounds",
  );
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  debugAssert(
    b.toString("ascii", 0, 4) === "RIFF" &&
      b.toString("ascii", 8, 12) === "WAVE" &&
      b.readUInt32LE(4) === b.length - 8,
  );
  let offset = 12,
    sampleRate = 0,
    dataBytes = 0,
    format = false,
    data = false;
  while (offset + 8 <= b.length) {
    const tag = b.toString("ascii", offset, offset + 4),
      length = b.readUInt32LE(offset + 4),
      start = offset + 8;
    debugAssert(start + length <= b.length);
    if (tag === "fmt ") {
      debugAssert(!format && length === 16);
      sampleRate = pcmRate(b, start);
      format = true;
    } else if (tag === "data") {
      debugAssert(!data && length > 0 && length % 2 === 0);
      dataBytes = length;
      data = true;
    } else debugAssert(false, 400, "Unsupported WAV chunk");
    offset = start + length + (length % 2);
  }
  debugAssert(
    format && data && offset === b.length && dataBytes / 2 <= sampleRate * 10,
  );
  return {
    sampleRate,
    // A focus boundary can leave a sub-ms tail after a full ten-second WAV.
    // Keep every sample and give each nonempty segment a monotonic ms span.
    durationMs: Math.max(1, Math.round((dataBytes / 2 / sampleRate) * 1000)),
  };
}

function screenshotSignature(
  screenshot: Uint8Array,
  mime: "image/png" | "image/jpeg",
) {
  return mime === "image/png"
    ? Buffer.from(screenshot.subarray(0, 8)).equals(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      )
    : screenshot[0] === 255 &&
        screenshot[1] === 216 &&
        screenshot[screenshot.length - 2] === 255 &&
        screenshot[screenshot.length - 1] === 217;
}

export function readScreenshot(input: Record<string, unknown>) {
  let screenshot: Uint8Array | undefined,
    mime: "image/png" | "image/jpeg" | undefined;
  if (input.screenshot !== undefined) {
    debugAssert(
      plain(input.screenshot) &&
        typeof input.screenshot.mime === "string" &&
        ["image/png", "image/jpeg"].includes(input.screenshot.mime) &&
        typeof input.screenshot.base64 === "string" &&
        input.screenshot.base64.length <=
          Math.ceil(L.screenshotBytes / 3) * 4 &&
        /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
          input.screenshot.base64,
        ),
    );
    mime = input.screenshot.mime as "image/png" | "image/jpeg";
    screenshot = Buffer.from(input.screenshot.base64, "base64");
    debugAssert(
      screenshot.length > 8 &&
        screenshot.length <= L.screenshotBytes &&
        screenshotSignature(screenshot, mime),
    );
  }
  return { screenshot, mime };
}
