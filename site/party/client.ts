import type { PartyCommand, PartySnapshot } from "fuse-network-protocol";
import { validPartySnapshot } from "./validate.js";

export class PartyFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export interface PartyTransport {
  request(
    code: string,
    token: string,
    command: PartyCommand,
    signal: AbortSignal,
  ): Promise<unknown>;
  delay(ms: number, signal: AbortSignal): Promise<void>;
}
export function browserTransport(url: string, view: Window): PartyTransport {
  return {
    async request(code, token, command, signal) {
      const response = await view.fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, token, command }),
        credentials: "omit",
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(command.type === "leave" ? 2500 : 22000),
        ]),
      });
      const body = await response.text();
      if (body.length > 32768)
        throw new PartyFailure("Invalid party response", 502);
      let value: unknown;
      try {
        value = JSON.parse(body);
      } catch {
        throw new PartyFailure("Party service unavailable", 502);
      }
      if (!response.ok)
        throw new PartyFailure(
          value &&
            typeof value === "object" &&
            "error" in value &&
            typeof value.error === "string"
            ? value.error.slice(0, 180)
            : "Party request failed",
          response.status,
        );
      return value;
    },
    delay(ms, signal) {
      return new Promise<void>((resolve) => {
        const done = () => {
          view.clearTimeout(timer);
          signal.removeEventListener("abort", done);
          resolve();
        };
        const timer = view.setTimeout(done, ms);
        signal.addEventListener("abort", done, { once: true });
        if (signal.aborted) done();
      });
    },
  };
}

export interface PartyConnection {
  update(state: PartySnapshot): void;
  notice(message: string, retry?: () => void): void;
  left(): void;
}

/** A single long poll can race any action. Only present a newer, validated snapshot for this member. */
export function connectParty(
  transport: PartyTransport,
  events: PartyConnection,
  token: string,
  room: string,
  display: boolean,
) {
  const controller = new AbortController();
  const departure = new AbortController();
  const { signal } = controller;
  let current: PartySnapshot | undefined;
  let code = room;
  let polling = false;
  let unsent: Extract<PartyCommand, { type: "report" }> | undefined;
  function notice(text: string, retry?: () => void) {
    if (unsent) {
      const report = unsent;
      events.notice(
        "Your score hasn’t been confirmed.",
        () => void send(report),
      );
    } else events.notice(text, retry);
  }
  const cancel = () => {
    controller.abort();
    departure.abort();
  };
  const request = async (command: PartyCommand) => {
    const response = await transport.request(code, token, command, signal);
    if (signal.aborted) return;
    if (
      !validPartySnapshot(response) ||
      (code && response.code !== code) ||
      response.display !== display ||
      (current && current.selfId !== response.selfId)
    )
      throw new PartyFailure("Could not verify the party state.", 502);
    if (
      unsent &&
      (command === unsent ||
        (response.revision > (current?.revision ?? 0) &&
          response.assignment?.attempt !== unsent.receipt.attempt))
    ) {
      unsent = undefined;
      notice("");
    }
    if (current && current.revision >= response.revision) return;
    code = response.code;
    current = response;
    events.update(response);
  };
  const message = (e: unknown) =>
    e instanceof PartyFailure
      ? e.message
      : "Couldn’t reach the party. Check your connection.";
  const retryable = (e: unknown) =>
    !(e instanceof PartyFailure) || e.status >= 500 || e.status === 429;
  async function poll() {
    if (polling || signal.aborted) return;
    polling = true;
    let failures = 0;
    while (current && !signal.aborted) {
      try {
        const revision = current.revision;
        await request({ type: "sync", revision });
        if (signal.aborted) break;
        // A busy gateway may send a snapshot immediately instead of parking.
        if (current.revision === revision) await transport.delay(1500, signal);
        if (signal.aborted) break;
        if (failures) notice("");
        failures = 0;
      } catch (error) {
        if (signal.aborted) break;
        if (!retryable(error) || ++failures >= 5) {
          polling = false;
          notice(message(error), () => void poll());
          return;
        }
        notice("Reconnecting to the party…");
        await transport.delay(500 * 2 ** failures, signal);
      }
    }
    polling = false;
  }
  async function send(command: PartyCommand) {
    if (signal.aborted) return;
    if (command.type === "leave") {
      // Stop presence updates before leaving, even if the leave reply is lost.
      controller.abort();
      events.notice("");
      try {
        await transport.request(code, token, command, departure.signal);
      } catch {
        // If the service missed the request, this seat will time out.
      }
      if (!departure.signal.aborted) events.left();
      return;
    }
    notice("");
    for (let retries = 0; !signal.aborted; retries++) {
      if (
        command.type === "report" &&
        current?.assignment?.attempt !== command.receipt.attempt
      )
        return;
      try {
        await request(command);
        if (signal.aborted) return;
        if (!polling) void poll();
        return;
      } catch (error) {
        if (signal.aborted) return;
        if (command.type === "report" && retryable(error)) {
          if (retries < 3) {
            await transport.delay(600 * 2 ** retries, signal);
            continue;
          }
          if (current?.assignment?.attempt !== command.receipt.attempt) return;
          unsent = command;
          notice("");
        } else notice(message(error));
        return;
      }
    }
  }
  return { cancel, send };
}
