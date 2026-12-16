import { useContext } from "react";
import { OsAnalyticsContext } from "../analytics/osAnalytics";
import { DesktopDepsContext } from "../desktop/desktopDepsContext";
import { FuseGamesContext } from "../fusegames/registry";
import { useFuseGameLauncher } from "../fusegames/useFuseGameLauncher";
import { GAMES } from "../retro/games";
import { GAME_IDS } from "../retro/gameIds";
import { WinampRegistryContext } from "../winamp/winampRegistryContext";
import { desktopTargets } from "./targets";
import type { AgentOs } from "./agentOs";
import type { AppState } from "../state/appState";
export function useGameServices() {
  const games = useContext(FuseGamesContext);
  const launcher = useFuseGameLauncher();
  const { openExternal } = useContext(DesktopDepsContext);
  const analytics = useContext(OsAnalyticsContext);
  const winamp = useContext(WinampRegistryContext);
  return { games, launcher, openExternal, analytics, winamp };
}

type Services = ReturnType<typeof useGameServices>;
export function gamePorts({
  live,
  games,
  commands,
  openExternal,
  analytics,
  winamp,
}: Omit<Services, "launcher"> & {
  live: { current: { state: AppState; launcher: Services["launcher"] } };
  commands: Pick<AgentOs["windows"], "open">;
}): Pick<AgentOs, "targets" | "games" | "music"> {
  return {
    targets: desktopTargets(games),
    games: {
      fuse: () =>
        games.games.map((game) => ({
          id: game.id,
          name: game.name,
          tagline: game.tagline,
        })),
      retro: () => GAME_IDS.map((id) => ({ id, name: GAMES[id].name })),
      launchMode: () => live.current.launcher.launchMode(),
      launch: (id, mode) => {
        const game = games.find(id);
        if (mode === undefined || !game) {
          const chosen = live.current.launcher.launchMode();
          live.current.launcher.launch(id);
          return chosen;
        }
        if (mode === "tab") {
          openExternal(games.embedUrl(game));
          analytics.gameLaunched(id, "tab");
          return "tab";
        }
        const open = live.current.state.windows.some(
          (window) => window.kind === "fusegame" && window.gameId === id,
        );
        commands.open({ kind: "fusegame", gameId: id });
        if (!open) analytics.gameLaunched(id, "window");
        return "window";
      },
    },
    music: {
      controls: () => winamp.first(),
      openAndPlay: () => {
        const unsubscribe = winamp.onRegister((loaded) => {
          unsubscribe();
          loaded.play();
        });
        commands.open({ kind: "winamp" });
      },
    },
  };
}
