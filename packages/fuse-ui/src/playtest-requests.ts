import type { BrowserPlaytestOptions, PlaytestAccount } from "./playtest.js";
import { createEndpoints } from "fuse-network-fe";
import {
  PermanentUploadError,
  StaleUploadError,
  type RecordingUpload,
} from "./playtest-outbox.js";
export class PlaytestRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}
export const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
function rejectResponse(response: Response): never {
  if (response.status === 401)
    throw new PlaytestRequestError(
      "Confirm your Google sign-in, then retry.",
      401,
    );
  if (response.status === 403)
    throw new PlaytestRequestError(
      "Microphone recording is restricted to approved developer accounts.",
      403,
    );
  if (response.status === 413)
    throw new PlaytestRequestError(
      "This attachment is too large. Capture a smaller screenshot and retry.",
      413,
    );
  if (response.status === 412)
    throw new PlaytestRequestError(
      "Recording access changed. Unsent audio remains on this device.",
      412,
    );
  if (response.status === 429)
    throw new Error("The upload limit was reached. Wait a moment, then retry.");
  throw new PlaytestRequestError(
    `Could not save (${response.status}). Retry when the service is available.`,
    response.status,
  );
}
interface Access {
  win: Window;
  identity: PlaytestAccount;
  readonly generation: number;
  checkAccess(generation: number): Promise<void>;
  requireSignInConfirmation(required: boolean): void;
}
function setAuthorization(
  headers: Headers,
  token: Awaited<ReturnType<PlaytestAccount["signedInToken"]>>,
  auth: { required: boolean; generation: number; access: Access },
) {
  const { required, generation: requestGeneration, access } = auth;
  if (required) {
    if (!token)
      throw new Error(
        "Sign in with an approved developer account to record audio.",
      );
    if (requestGeneration !== access.generation)
      throw new Error("Account changed. Retry after sign-in.");
    headers.set("Authorization", `Bearer ${token}`);
  } else if (token && requestGeneration === access.generation)
    headers.set("Authorization", `Bearer ${token}`);
}
function shouldProbe(
  access: Access,
  response: Response,
  requestGeneration: number,
  path: string,
) {
  if (response.status === 401 && requestGeneration === access.generation)
    access.requireSignInConfirmation(true);
  if (
    requestGeneration === access.generation &&
    (response.status === 401 || response.status === 403)
  ) {
    // A resource denial can mean missing audio or a different owner,
    // rather than revoked developer access. Only /me can revoke access.
    return path !== "/api/dev/me";
  }
  return false;
}

export function createRequests(
  options: BrowserPlaytestOptions,
  access: Access,
) {
  const { win, identity, checkAccess } = access;
  const endpoints = createEndpoints(
    {
      basePath: new URL("./", win.location.href).pathname,
      apiOrigin: options.apiOrigin ?? import.meta.env?.VITE_API_ORIGIN,
    },
    win.location.origin,
  );
  const schedule = (run: () => void, ms: number) => {
    const timer = win.setTimeout(run, ms);
    return () => win.clearTimeout(timer);
  };
  return { schedule, request };
  async function request(
    path: string,
    init: RequestInit = {},
    authorized = false,
    optionalIdentity = false,
  ): Promise<unknown> {
    const requestGeneration = access.generation;
    const headers = new Headers(init.headers);
    if (authorized || optionalIdentity)
      setAuthorization(headers, await identity.signedInToken(), {
        required: authorized,
        generation: requestGeneration,
        access,
      });
    const controller = new AbortController();
    const cancel = schedule(() => controller.abort(), 20000);
    try {
      const response = await (options.fetch ?? win.fetch.bind(win))(
        endpoints.apiUrl(path),
        {
          ...init,
          headers,
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        if (
          authorized &&
          shouldProbe(access, response, requestGeneration, path)
        )
          await checkAccess(requestGeneration);
        rejectResponse(response);
      }
      return response.json();
    } finally {
      cancel();
    }
  }
}
type PlaytestRequest = ReturnType<typeof createRequests>["request"];
export function recordingUpload(
  request: PlaytestRequest,
  callbacks: {
    denied(path: string): void;
    saved(id: string, endMs: number): void;
  },
): RecordingUpload {
  const uploadRequest: typeof request = (...input) =>
    request(...input).catch((error: unknown) => {
      if (error instanceof PlaytestRequestError && error.status === 412) {
        callbacks.denied(input[0]);
        throw new StaleUploadError(error.message);
      }
      if (
        error instanceof PlaytestRequestError &&
        [400, 404, 410, 413, 422].includes(error.status)
      )
        throw new PermanentUploadError(
          `The service refused it (${error.status}).`,
        );
      throw error;
    });
  return {
    async segment(session, segment) {
      const acknowledgement = object(
        await uploadRequest(
          `/api/telemetry/recordings/${session.id}/segments/${segment.sequence}`,
          {
            method: "PUT",
            headers: {
              "Content-Type": "audio/wav",
              "X-Recording-Start-Ms": String(segment.startMs),
              "X-Recording-Game-Id": segment.gameId ?? session.gameId,
            },
            body: segment.blob,
          },
          true,
        ),
      );
      if (
        acknowledgement.saved !== true ||
        acknowledgement.sequence !== segment.sequence ||
        acknowledgement.startMs !== segment.startMs ||
        acknowledgement.endMs !== segment.endMs
      )
        throw new Error(
          "The service did not confirm this audio chunk. Retry uploads.",
        );
      callbacks.saved(session.id, segment.endMs);
    },
    async finish(session) {
      const acknowledgement = object(
        await uploadRequest(
          `/api/telemetry/recordings/${session.id}/finish`,
          json({}),
          true,
        ),
      );
      const saved = object(acknowledgement.recording);
      if (saved.id !== session.id || saved.status !== "finished")
        throw new Error(
          "The service did not confirm recording completion. Retry uploads.",
        );
    },
  };
}
