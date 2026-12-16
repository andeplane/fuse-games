import { createHowToPlay } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { createPartyGame, partyGameSession } from "fuse-ui/party-game";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import {
  bindAudioInput,
  browserAudioDependencies,
  createAudioControl,
  createGameAudio,
} from "fuse-ui/game-audio";
import { safeStorage } from "fuse-ui/safe-storage";
import { createTopBar } from "fuse-ui";
import { createEndpoints } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { createAppPortal, el } from "fuse-ui";
import { LEVEL_COUNT } from "../engine/index.js";
import { createProgression } from "./progression.js";
import { GAME_ID } from "../basics.js";
import { ELASTO_SONGS } from "./audio.js";
import { levelFrom } from "./presenter.js";
import { keys, safeStore } from "./session.js";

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
  const progression = createProgression(store, names);
  const unlockedLevel = () => progression.next ?? LEVEL_COUNT - 1;
  /** The level a room's lobby last chose. */
  const roomLevelKey = `${GAME}-room-level`;
  let query = new URLSearchParams(location.search);
  const muted = query.has("mute");
  const app = document.querySelector<HTMLElement>("#app")!;
  /** One sound bus for the page: the header's button, `M` and the remembered volumes are the shared module's. */
  const audio = createGameAudio(
    browserAudioDependencies(safeStorage(() => localStorage)),
    { forceMute: muted },
  );
  // Music is supplied by the shared header; this bus owns the game effects.
  bindAudioInput(audio, document, window);
  const audioControl = createAudioControl(document, audio, { music: false });
  const secret = () => uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
  /** A link within the game that keeps this page's developer flags. */
  const withFlags = (path: string) =>
    ["mute", "probe"]
      .filter((flag) => query.has(flag))
      .reduce(
        (link, flag) => `${link}${link.includes("?") ? "&" : "?"}${flag}`,
        path,
      );
  const levelTimesUrl = (level: number) =>
    endpoints.apiUrl(`/api/games/${GAME}/level-times?level=${level}`);
  const setText = (node: HTMLElement, value: string) => {
    if (node.textContent !== value) node.textContent = value;
  };
  const coarse = () => matchMedia("(pointer: coarse)").matches;
  /** An old or shared link may point beyond the progress saved in this browser. */
  const soloLevel = (): number => {
    const requested = levelFrom(
      query.get("level") ?? store.getItem(names.level),
      0,
    );
    return requested <= unlockedLevel() ? requested : unlockedLevel();
  };
  const soloUrl = (level: number | "random") =>
    withFlags(
      endpoints.appUrl(
        level === "random" ? "?solo=1&random=1" : `?solo=1&level=${level}`,
      ),
    );
  /** The level a new room starts on: the last lobby's choice, else the tour. */
  const roomLevel = (): number => {
    const stored = store.getItem(roomLevelKey);
    return levelFrom(stored, 0);
  };

  const GUIDE = {
    controls: [
      { keys: "↑ / W", action: "Gas" },
      { keys: "↓ / S", action: "Brake" },
      { keys: "← → / A D", action: "Volt: rotate the bike left or right" },
      { keys: "SPACE", action: "Turn around" },
      { keys: "ENTER / R", action: "Restart from the start" },
      {
        keys: "GAMEPAD",
        action: "A gas, B brake, LB RB volt, X turn, Y restart",
      },
    ],
    touchControls: [
      {
        keys: "GAS / BRAKE",
        action: "Right thumb: hold to drive, brake to stop",
      },
      { keys: "⟲ ⟳", action: "Left thumb: rotate the bike in the air" },
      { keys: "TURN", action: "Face the other way" },
    ],
    goal: "Eat every apple, then touch the flower. Keep your head off the ground: the bike is springy and flips easily.",
  } as const;

  const QUICK_GUIDE = {
    controls: [
      { keys: "↑ ↓", action: "Gas, brake" },
      { keys: "← →", action: "Rotate" },
      { keys: "SPACE", action: "Turn around" },
      { keys: "ENTER", action: "Restart" },
    ],
    touchControls: [
      { keys: "GAS / BRAKE", action: "Drive" },
      { keys: "⟲ ⟳", action: "Rotate" },
      { keys: "TURN", action: "Turn around" },
    ],
    goal: "Every apple, then the flower. Mind your head.",
  } as const;

  function logo(): HTMLElement {
    const brand = el("a", "", "ef-brand");
    brand.href = withFlags(endpoints.appUrl());
    brand.append(
      el("b", "ELASTO", "ef-brand-elasto"),
      el("b", "FUSE", "ef-brand-fuse"),
      el("small", "SPRINGY BIKE TRIALS"),
    );
    return brand;
  }
  function header(extra: HTMLElement[] = []): HTMLElement {
    const bar = el("header", "", "ef-top");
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
      music: ELASTO_SONGS,
      element: bar,
      gameId: GAME,
      sound: audioControl.sound,
    });
  }

  function keyHelp(): HTMLElement {
    return createHowToPlay(GUIDE);
  }

  return {
    muted,
    GAME,
    assignment,
    party,
    analytics,
    reportPlay,
    endpoints,
    social,
    store,
    names,
    progression,
    unlockedLevel,
    roomLevelKey,
    app,
    audio,
    secret,
    withFlags,
    levelTimesUrl,
    setText,
    coarse,
    soloLevel,
    soloUrl,
    roomLevel,
    GUIDE,
    QUICK_GUIDE,
    header,
    keyHelp,
    get query() {
      return query;
    },
    setQuery(params: URLSearchParams) {
      query = params;
    },
  };
}
