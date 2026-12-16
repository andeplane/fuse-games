export const ROOM_RECONNECT_GRACE_MS = 90_000;
const CODE_RADIX = 36;
const CODE_LENGTH = 6;
const UINT32_SPACE = 2 ** 32;
const MAX_RANDOM_DRAWS = 64;
const MAX_RESERVATION_ATTEMPTS = 12;
export const ROOM_CODE_SPACE = CODE_RADIX ** CODE_LENGTH;
export const validRoomCode = (code: string): boolean =>
  /^[A-Z0-9]{6}$/.test(code);
/** Uniform cryptographic mapping; injectable uint32 source keeps tests deterministic. */
export function generateRoomCode(
  nextUint32: () => number = () =>
    crypto.getRandomValues(new Uint32Array(1))[0]!,
): string {
  const limit = Math.floor(UINT32_SPACE / ROOM_CODE_SPACE) * ROOM_CODE_SPACE;
  for (let attempt = 0; attempt < MAX_RANDOM_DRAWS; attempt++) {
    const value = nextUint32();
    if (!Number.isSafeInteger(value) || value < 0 || value >= UINT32_SPACE)
      throw new Error("Invalid random source");
    if (value >= limit) continue;
    return (value % ROOM_CODE_SPACE)
      .toString(CODE_RADIX)
      .toUpperCase()
      .padStart(CODE_LENGTH, "0");
  }
  throw new Error("Random source rejection limit");
}
/** Reservation must be transactional. False means only a live-code collision; other errors propagate. */
export async function reserveRoomCode(
  reserve: (code: string) => Promise<boolean>,
  nextCode: () => string = generateRoomCode,
): Promise<string | undefined> {
  for (let attempt = 0; attempt < MAX_RESERVATION_ATTEMPTS; attempt++) {
    const code = nextCode();
    if (await reserve(code)) return code;
  }
  return undefined;
}
