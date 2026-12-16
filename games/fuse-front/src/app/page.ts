import { createTopBar, createLandingCard, el } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { createPlayMetrics, startGameAnalytics } from "fuse-ui/play-metrics";
import { createAppPortal } from "fuse-ui/portal";
import { safeStorage } from "fuse-ui/safe-storage";
import { createEndpoints, createRoom, validRoomCode } from "fuse-network-fe";
import { FRONT_GUIDE } from "./hud-state.js";
import { GAME_ID, keys, roomFailure } from "./session.js";
import { createAudio } from "./audio/index.js";

const app = document.querySelector<HTMLElement>("#app")!;
const base = import.meta.env.BASE_URL;
const analytics = startGameAnalytics(GAME_ID);
const reportPlay = createPlayMetrics(analytics.track, () => performance.now());
const social = createGameSocial({
  gameId: GAME_ID,
  base,
  apiOrigin: import.meta.env.VITE_API_ORIGIN,
  document,
  window,
  fetch: (input, init) => fetch(input, init),
  track: analytics.track,
});
const endpoints = createEndpoints(
  {
    basePath: `${base}${GAME_ID.replaceAll("-", "")}/`,
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
  },
  location.origin,
);
const store = safeStorage(() => localStorage);
// `?mute` and `?2d` (the pixel battlefield) stay on every link the page makes; `?quality=low|high`, read once here, fixes
// the 3D look.
const params = new URLSearchParams(location.search);
/** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
const drawAhead = params.get("lead") !== "off",
  /** `?probe` publishes where this device's hero was last drawn, for `scripts/lead-press-latency.ts`. */
  probe = params.has("probe");
const sticky = ["mute", "2d"].filter((flag) => params.has(flag));
const link = (query = "") =>
  endpoints.appUrl(
    sticky.reduce((url, flag) => `${url}${url ? "&" : "?"}${flag}`, query),
  );
/** An army's colour: red, blue. */
const teamColor = (team: number) => (team % 2 ? "#3a6ae0" : "#d8402a");
// Sound: this browser's MUSIC and SFX choices, kept; `?mute` silences the page and leaves them alone.
const sound = createAudio(store, keys.audio, params.has("mute"), app);
const { audio } = sound;

export function header(extra: HTMLElement[] = []): HTMLElement {
  const top = el("header", "", "ff-top");
  const brand = el("a", "FUSE FRONT", "ff-brand");
  brand.href = link();
  top.append(
    createAppPortal({
      document,
      current: GAME_ID,
      base,
      search: location.search,
    }).element,
    brand,
    social.element(),
    el("span", "", "ff-top-gap"),
    ...extra,
  );
  return createTopBar({
    element: top,
    gameId: GAME_ID,
    sound: {
      enabled: () => audio.enabled("music") || audio.enabled("effects"),
      forcedMute: params.has("mute"),
      setEnabled: (on) => {
        audio.set("music", on);
        audio.set("effects", on);
        if (on) audio.unlock();
      },
    },
  });
}

export function landing(navigate: (query: string) => void, error = ""): void {
  audio.scene({ kind: "menu" });
  const card = createLandingCard({
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSE FRONT",
    howToPlay: FRONT_GUIDE,
    tagline: "Push the lanes. Hold the jungle. Raze the fort.",
    soloText: "SOLO VS BOTS",
    valid: validRoomCode,
    async onCreate() {
      try {
        const room = await createRoom(endpoints.apiUrl, fetch, GAME_ID);
        store.setItem(keys.host(room.code), room.token);
        navigate(`?room=${room.code}`);
      } catch (failure) {
        throw new Error(
          roomFailure(
            failure instanceof Error ? failure.message : String(failure),
          ),
        );
      }
    },
    onSolo: () => navigate("?solo=1"),
    onJoin: (code) => navigate(`?room=${code}`),
  });
  card.error.textContent = error;
  app.replaceChildren(header(), card.element);
}

export {
  app,
  link,
  store,
  reportPlay,
  social,
  endpoints,
  params,
  sticky,
  drawAhead,
  probe,
  audio,
  teamColor,
};
