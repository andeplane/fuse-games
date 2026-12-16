import type { PortalGame } from "fuse-ui/portal";
import type { FuseGameRegistry } from "../fusegames/registry";
import {
  createFuseGameRegistry,
  FuseGamesContext,
} from "../fusegames/registry";
import { MemoryLastPlayedStore } from "../launcher/lastPlayedStore";
import type { LauncherDeps } from "../launcher/launcherDepsContext";
import { LauncherDepsContext } from "../launcher/launcherDepsContext";
import type { HallOfFameDeps } from "../halloffame/hallOfFameDepsContext";
import { HallOfFameDepsContext } from "../halloffame/hallOfFameDepsContext";
import { MemoryLeaderboardService } from "../halloffame/leaderboardService";
import type { GamesDeps } from "../retro/gamesDepsContext";
import { GamesDepsContext } from "../retro/gamesDepsContext";
import { provider } from "./testProvider";
/** Three Fuse games as the portal would list them; only Fuseball ships a desktop icon and a screenshot. */
export const FIXTURE_GAMES: readonly PortalGame[] = [
  {
    id: "fuseball",
    name: "Fuseball",
    tagline: "Five-a-side with rockets",
    mark: "FB",
    accent: "#ff5533",
    order: 1,
    path: "fuseball/",
    screenshot: "gallery/fuseball.jpg",
    icon: "fuseos/game-icons/fuseball.png",
  },
  {
    id: "fuse-riders",
    name: "Fuse Riders",
    tagline: "Light cycles for five",
    mark: "FR",
    accent: "#33ddff",
    order: 2,
    path: "fuse-riders/",
  },
  {
    id: "fuse-birds",
    name: "Fuse Birds",
    tagline: "Flap, dodge, survive",
    mark: "FBi",
    accent: "#ffcc00",
    order: 3,
    path: "fuse-birds/",
  },
];

export const TEST_BASE = "/fuse-riders/";

export function createTestGames(
  games: readonly PortalGame[] = FIXTURE_GAMES,
  options: { muted?: boolean; base?: string } = {},
): FuseGameRegistry {
  return createFuseGameRegistry({
    games,
    base: options.base ?? TEST_BASE,
    muted: options.muted ?? false,
  });
}

/** Deterministic retro games: a fixed clock, no ticking timer and a repeating random sequence. */
export function createTestGamesDeps(
  overrides: Partial<GamesDeps> = {},
): GamesDeps {
  let seed = 0;
  return {
    resolveUrl: (path) => `https://fuseos.test${TEST_BASE}${path}`,
    now: () => Date.UTC(1998, 5, 25, 12, 34),
    subscribeSeconds: () => () => undefined,
    subscribeFrames: () => () => undefined,
    random: () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    },
    ...overrides,
  };
}

/** Launcher deps with an empty in-memory last-played map; where a game opens comes from `launchDevice` and `prefsStore`. */
export function createTestLauncherDeps(
  overrides: Partial<LauncherDeps> = {},
): LauncherDeps {
  return {
    lastPlayed: new MemoryLastPlayedStore(),
    ...overrides,
  };
}
export type GameOptions = {
  /** Defaults to an empty last-played map; where PLAY opens a game follows `launchDevice` and `prefsStore`. */
  launcherDeps?: Partial<LauncherDeps>;
  /** Defaults to the three fixture games; pass `[]` for an empty desktop. */
  games?: readonly PortalGame[];
  muted?: boolean;
  gamesDeps?: Partial<GamesDeps>;
  /** Defaults to an empty memory leaderboard service (every game: no rated players yet). */
  hallOfFameDeps?: HallOfFameDeps;
};
export function createGameFixture(options: GameOptions) {
  const launcherDeps = createTestLauncherDeps(options.launcherDeps);
  const games = createTestGames(options.games ?? FIXTURE_GAMES, {
    muted: options.muted,
  });
  const gamesDeps = createTestGamesDeps(options.gamesDeps);
  const hallOfFameDeps: HallOfFameDeps = options.hallOfFameDeps ?? {
    leaderboards: new MemoryLeaderboardService(
      Object.fromEntries(
        (options.games ?? FIXTURE_GAMES).map((game) => [game.id, []]),
      ),
    ),
  };
  return {
    launcherDeps,
    games,
    gamesDeps,
    hallOfFameDeps,
    fuseGamesProviders: [provider(FuseGamesContext, games)],
    gamesDepsProviders: [provider(GamesDepsContext, gamesDeps)],
    launcherDepsProviders: [provider(LauncherDepsContext, launcherDeps)],
    hallOfFameDepsProviders: [provider(HallOfFameDepsContext, hallOfFameDeps)],
  };
}
