import { createTopBar, createAppPortal, el } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { createPartyGame, partyGameSession } from "fuse-ui/party-game";
import {
  bindAudioInput,
  browserAudioDependencies,
  createAudioControl,
  createGameAudio,
} from "fuse-ui/game-audio";
import { safeStorage } from "fuse-ui/safe-storage";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import {
  SCORINGS,
  isBotLevel,
  isFormat,
  type BotLevel,
  type Format,
  type Scoring,
} from "../engine/index.js";
import { GAME_ID } from "../basics.js";
import { DEFAULT_SETTINGS } from "../online/game.js";
import { createSfx, VOLLEY_SONGS } from "./audio.js";
import { keys, safeStore } from "fuse-ui/room-session";

export type Page = ReturnType<typeof createPage>;

export function createPage() {
  const GAME = GAME_ID;
  const assignment = partyGameSession(GAME);
  const party = createPartyGame(assignment);
  const analytics = startGameAnalytics(GAME);
  const reportPlay = createPlayMetrics(analytics.track, () =>
    performance.now(),
  );
  const endpoints = createEndpoints(
    {
      basePath: `${import.meta.env.BASE_URL}${GAME.replaceAll("-", "")}/`,
      apiOrigin: import.meta.env.VITE_API_ORIGIN,
    },
    location.origin,
  );
  const social = createGameSocial({
    gameId: GAME,
    base: import.meta.env.BASE_URL,
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
    document,
    window,
    fetch: (input, init) => fetch(input, init),
    track: analytics.track,
  });
  const store = safeStore(() => localStorage);
  const names = keys(GAME);
  const scoringKey = `${GAME}-scoring`,
    botKey = `${GAME}-bot`,
    formatKey = `${GAME}-format`,
    teamKey = `${GAME}-team`,
    doublesKey = `${GAME}-doubles`;
  let query = new URLSearchParams(location.search);
  const muted = query.has("mute");
  /** One sound bus for the page: the mute and volumes are remembered across games, `?mute` keeps a preview silent. */
  const audio = createGameAudio(
    browserAudioDependencies(safeStorage(() => localStorage)),
    { forceMute: muted },
  );
  // Music is supplied by the shared header; this bus owns the game effects.
  bindAudioInput(audio, document, window);
  const audioControl = createAudioControl(document, audio, { music: false });
  const app = document.querySelector<HTMLElement>("#app")!;
  const secret = () => uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
  /** For smokes and demos: `?autopilot` plays this device's blob with the bot's answers, through the same held controls. */
  const autopilot = query.has("autopilot");
  /** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
  const drawAhead = query.get("lead") !== "off";
  /** For latency measurements: `?probe` publishes where this device's blob was last drawn as `window.__fuseVolleyProbe`. */
  const probe = query.has("probe");
  /** `?trace` keeps the last few seconds of drawn positions on `window.fuseVolleyTrace`, for smoothness checks. */
  const trace:
    | {
        t: number;
        bx: number;
        by: number;
        x0: number;
        x1: number;
        y0: number;
        y1: number;
        ahead: number;
        tick: number;
        forward: boolean;
      }[]
    | undefined = query.has("trace") ? [] : undefined;
  if (trace) Object.assign(window, { fuseVolleyTrace: trace });
  /** A link within the game that keeps this page's developer flags. */
  const withFlags = (path: string) => {
    const kept = ["mute", "autopilot", "probe"].filter((flag) =>
      query.has(flag),
    );
    const lead = drawAhead ? [] : ["lead=off"];
    const all = [...kept, ...lead];
    return all.length
      ? `${path}${path.includes("?") ? "&" : "?"}${all.join("&")}`
      : path;
  };
  const chosenScoring = (): Scoring => {
    const asked = query.get("scoring") ?? store.getItem(scoringKey);
    return (
      SCORINGS.find((known) => known === asked) ?? DEFAULT_SETTINGS.scoring
    );
  };
  /**
   * The format: `?mode=` (1v1, 2v2, 3v3 or 2v2v2), else the last choice, else an older page's `?team=` or doubles flag.
   */
  const chosenFormat = (): Format => {
    const asked = query.get("mode") ?? store.getItem(formatKey);
    if (isFormat(asked)) return asked;
    const team = query.get("team") ?? store.getItem(teamKey);
    if (team === "2" || team === "3") return `${team}v${team}` as Format;
    return (query.get("doubles") ?? store.getItem(doublesKey)) === "1"
      ? "2v2"
      : DEFAULT_SETTINGS.format;
  };
  const chosenBot = (): BotLevel => {
    const raw = Number(query.get("bot") ?? store.getItem(botKey) ?? NaN);
    return isBotLevel(raw) ? raw : DEFAULT_SETTINGS.bot;
  };

  function logo(): HTMLElement {
    const brand = el("a", "", "fv-brand");
    brand.href = withFlags(endpoints.appUrl());
    brand.append(
      el("b", "FUSE", "fv-brand-fuse"),
      el("b", "VOLLEY", "fv-brand-volley"),
      el("small", "NEON BLOB VOLLEYBALL"),
    );
    return brand;
  }
  function header(
    extra: HTMLElement[] = [],
    onOpenChange?: (open: boolean) => void,
  ): HTMLElement {
    const bar = el("header", "", "fv-top");
    const portal = createAppPortal({
      document,
      current: GAME,
      base: import.meta.env.BASE_URL,
      search: location.search,
    });
    bar.append(
      portal.element,
      logo(),
      social.element(),
      audioControl.element,
      ...extra,
    );
    return createTopBar({
      music: VOLLEY_SONGS,
      element: bar,
      gameId: GAME,
      onOpenChange,
      sound: audioControl.sound,
    });
  }

  return {
    GAME,
    assignment,
    party,
    analytics,
    reportPlay,
    endpoints,
    social,
    store,
    names,
    scoringKey,
    botKey,
    formatKey,
    muted,
    app,
    secret,
    autopilot,
    drawAhead,
    probe,
    trace,
    withFlags,
    header,
    chosenScoring,
    chosenFormat,
    chosenBot,
    get flags() {
      return query;
    },
    enterSolo(params: URLSearchParams) {
      query = params;
    },
    createSounds: () => createSfx(audio),
  };
}
