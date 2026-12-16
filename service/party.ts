import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import {
  AddressBudget,
  generateRoomCode,
  RoomError,
  type HttpExtension,
  type ReservePartyPoll,
} from "fuse-network-be";
import { PartyService, type Rooms } from "./party-service.js";
import type { PartyDatabase } from "./party-database.js";
import { status } from "./party-status.js";

export { PartyService };

const REQUEST_TIMEOUT_MS = 10_000;
const REQUEST_MAX_BYTES = 12_288;
const REQUEST_BURST = 120;
const REQUESTS_PER_SECOND = 12;
const SECRET_BYTES = 32;
const ATTEMPT_BYTES = 16;

async function readRequest(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  const timeout = setTimeout(
    () => req.destroy(new RoomError(status.timeout, "Party request timed out")),
    REQUEST_TIMEOUT_MS,
  );
  try {
    for await (const chunk of req as AsyncIterable<Buffer>) {
      bytes += chunk.length;
      if (bytes > REQUEST_MAX_BYTES)
        throw new RoomError(status.tooLarge, "Party request too large");
      chunks.push(chunk);
    }
  } finally {
    clearTimeout(timeout);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RoomError(status.badRequest, "Invalid party request");
  }
}

export function partyHttp(
  parties: PartyDatabase,
  rooms: Rooms,
  now: () => number,
  reservePartyPoll: ReservePartyPoll,
): HttpExtension {
  const budget = new AddressBudget(now, REQUEST_BURST, REQUESTS_PER_SECOND);
  const service = new PartyService(parties, rooms, {
    now,
    reservePartyPoll,
    draw: () => ({
      code: generateRoomCode(),
      secret: randomBytes(SECRET_BYTES).toString("hex"),
      attempt: randomBytes(ATTEMPT_BYTES).toString("hex"),
    }),
    schedule: (fn, ms) => {
      const timer = setTimeout(fn, ms);
      return () => clearTimeout(timer);
    },
  });
  return {
    async handle(req, res, address) {
      if (new URL(req.url ?? "/", "http://party").pathname !== "/api/party")
        return false;
      if (req.method !== "POST")
        throw new RoomError(status.methodNotAllowed, "Use POST");
      if (!budget.take(address))
        throw new RoomError(
          status.rateLimited,
          "Too many party requests. Try again shortly.",
        );
      const controller = new AbortController();
      const close = () => controller.abort();
      res.once("close", close);
      try {
        const reply = await service.run(
          await readRequest(req),
          address,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          res.writeHead(status.ok, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          });
          res.end(JSON.stringify(reply));
        }
      } finally {
        res.off("close", close);
      }
      return true;
    },
  };
}
