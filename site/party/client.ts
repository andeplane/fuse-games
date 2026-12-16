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

type ScoreReport = Extract<PartyCommand, { type: "report" }>;
const message = (e: unknown) =>
  e instanceof PartyFailure
    ? e.message
    : "Couldn’t reach the party. Check your connection.";
const retryable = (e: unknown) =>
  !(e instanceof PartyFailure) || e.status >= 500 || e.status === 429;

function verifySnapshot(
  response: unknown,
  code: string,
  display: boolean,
  current?: PartySnapshot,
): asserts response is PartySnapshot {
  if (
    !validPartySnapshot(response) ||
    (code && response.code !== code) ||
    response.display !== display ||
    (current && current.selfId !== response.selfId)
  )
    throw new PartyFailure("Could not verify the party state.", 502);
}

function clearsReport(
  command: PartyCommand,
  response: PartySnapshot,
  current: PartySnapshot | undefined,
  unsent: ScoreReport | undefined,
) {
  return (
    unsent &&
    (command === unsent ||
      (response.revision > (current?.revision ?? 0) &&
        response.assignment?.attempt !== unsent.receipt.attempt))
  );
}

function staleReport(
  command: PartyCommand,
  current: PartySnapshot | undefined,
) {
  return (
    command.type === "report" &&
    current?.assignment?.attempt !== command.receipt.attempt
  );
}

/** A single long poll can race any action. Only present a newer, validated snapshot for this member. */
export function connectParty(
  transport: PartyTransport,
  events: PartyConnection,
  token: string,
  room: string,
  display: boolean,
) {
  const { cancel, send } = new PartyClient(transport, events, {
    token,
    room,
    display,
  });
  return { cancel, send };
}

class PartyClient {
  private readonly controller = new AbortController();
  private readonly departure = new AbortController();
  private readonly signal = this.controller.signal;
  private current?: PartySnapshot;
  private polling = false;
  private unsent?: ScoreReport;

  constructor(
    private readonly transport: PartyTransport,
    private readonly events: PartyConnection,
    { token, room, display }: { token: string; room: string; display: boolean },
  ) {
    this.token = token;
    this.code = room;
    this.display = display;
  }
  private readonly token: string;
  private code: string;
  private readonly display: boolean;

  private notice(text: string, retry?: () => void) {
    if (this.unsent) {
      const report = this.unsent;
      this.events.notice(
        "Your score hasn’t been confirmed.",
        () => void this.send(report),
      );
    } else this.events.notice(text, retry);
  }
  readonly cancel = () => {
    this.controller.abort();
    this.departure.abort();
  };
  private async request(command: PartyCommand) {
    const response = await this.transport.request(
      this.code,
      this.token,
      command,
      this.signal,
    );
    if (this.signal.aborted) return;
    verifySnapshot(response, this.code, this.display, this.current);
    if (clearsReport(command, response, this.current, this.unsent)) {
      this.unsent = undefined;
      this.notice("");
    }
    if (this.current && this.current.revision >= response.revision) return;
    this.code = response.code;
    this.current = response;
    this.events.update(response);
  }
  private reconnect(error: unknown, failures: number) {
    if (!retryable(error) || ++failures >= 5) {
      this.polling = false;
      this.notice(message(error), () => void this.poll());
      return;
    }
    this.notice("Reconnecting to the party…");
    return failures;
  }

  private async poll() {
    if (this.polling || this.signal.aborted) return;
    this.polling = true;
    let failures = 0;
    while (this.current && !this.signal.aborted) {
      try {
        const revision = this.current.revision;
        await this.request({ type: "sync", revision });
        if (this.signal.aborted) break;
        // A busy gateway may send a snapshot immediately instead of parking.
        if (this.current.revision === revision)
          await this.transport.delay(1500, this.signal);
        if (this.signal.aborted) break;
        if (failures) this.notice("");
        failures = 0;
      } catch (error) {
        if (this.signal.aborted) break;
        const next = this.reconnect(error, failures);
        if (!next) return;
        failures = next;
        await this.transport.delay(500 * 2 ** failures, this.signal);
      }
    }
    this.polling = false;
  }
  private async leave(command: PartyCommand) {
    // Stop presence updates before leaving, even if the leave reply is lost.
    this.controller.abort();
    this.events.notice("");
    try {
      await this.transport.request(
        this.code,
        this.token,
        command,
        this.departure.signal,
      );
    } catch {
      // If the service missed the request, this seat will time out.
    }
    if (!this.departure.signal.aborted) this.events.left();
  }
  readonly send = (command: PartyCommand) => {
    if (this.signal.aborted) return Promise.resolve();
    return command.type === "leave"
      ? this.leave(command)
      : this.sendAction(command);
  };
  private actionFailure(
    command: PartyCommand,
    error: unknown,
    retries: number,
  ) {
    if (command.type !== "report" || !retryable(error)) {
      this.notice(message(error));
      return;
    }
    if (retries < 3)
      return this.transport.delay(600 * 2 ** retries, this.signal);
    if (staleReport(command, this.current)) return;
    this.unsent = command;
    this.notice("");
  }

  private async sendAction(command: PartyCommand) {
    this.notice("");
    for (let retries = 0; !this.signal.aborted; retries++) {
      if (staleReport(command, this.current)) return;
      try {
        await this.request(command);
        if (this.signal.aborted) return;
        if (!this.polling) void this.poll();
        return;
      } catch (error) {
        if (this.signal.aborted) return;
        const retry = this.actionFailure(command, error, retries);
        if (!retry) return;
        await retry;
      }
    }
  }
}
