import { setPhoneGamePlaying } from "fuse-ui/embedded";
import { TEAM_COLORS } from "./arena.js";
import { createBattleCharts } from "./charts.js";
import type { FuseParticlesSettings } from "../game/index.js";
import {
  type FuseParticlesRuntime,
  type FuseParticlesCallbacks,
} from "./runtime.js";
import type { RoomScreen } from "./room-screen.js";

type RoomFrame = Parameters<FuseParticlesCallbacks["state"]>[0];
function presentResults(
  results: RoomScreen["results"],
  frame: RoomFrame,
  battle: NonNullable<RoomFrame["battle"]>,
  me: string,
) {
  const winner = frame.fighters[battle.winner ?? -1];
  results.show({
    game: "FUSEPARTICLES",
    context: `${frame.fighters.length} players · ${Math.floor(battle.tick / 20)}s`,
    headline: winner ? `${winner.name} wins` : "Draw",
    accent: TEAM_COLORS[battle.winner ?? -1],
    standings: {
      columns: ["Core HP", "Kills", "Gold"],
      rows: frame.fighters
        .map((seat, index) => ({
          id: seat.id,
          name: seat.name,
          placement:
            1 +
            battle.cores.filter((core) => core.hp > battle.cores[index]!.hp)
              .length,
          color: TEAM_COLORS[index]!,
          you: seat.id === me,
          ...(seat.bot ? { tag: "AI" } : {}),
          values: [
            battle.cores[index]!.hp,
            battle.cores[index]!.kills,
            battle.cores[index]!.gold,
          ].map((value) => String(Math.floor(value))),
        }))
        .sort((a, b) => a.placement - b.placement),
    },
    sections: [
      {
        title: "Match statistics",
        content: [
          createBattleCharts(
            battle,
            frame.fighters.map((seat) => seat.name),
          ),
        ],
      },
    ],
  });
}

function resultView(results: RoomScreen["results"], display: boolean) {
  let resultKey = "";
  function showResults(
    frame: RoomFrame,
    state: ReturnType<FuseParticlesRuntime["roomState"]>,
    resultConfirmed: boolean,
    isHost: boolean,
    me: string,
  ) {
    if (frame.phase === "over" && frame.battle) {
      const battle = frame.battle;
      const nextKey = `${frame.matchId}:${state?.decidedTick}:${battle.winner}:${battle.cores.map((core) => [core.hp, core.kills])}`;
      if (nextKey !== resultKey) {
        resultKey = nextKey;
        presentResults(results, frame, battle, me);
      }
      results.update({
        status: resultConfirmed ? undefined : "Confirming match results…",
        actions:
          isHost && !display
            ? [
                { id: "lobby", label: "Room", disabled: !resultConfirmed },
                {
                  id: "rematch",
                  label: "Play again",
                  primary: true,
                  disabled: !resultConfirmed,
                },
              ]
            : [],
      });
    } else if (results.open) {
      results.hide();
      resultKey = "";
    }
  }

  return showResults;
}

export function createRoomView(
  { main, live, battleSection, arena, commands, menu, results }: RoomScreen,
  display: boolean,
) {
  const showResults = resultView(results, display);
  function showRoomScreen(frame: RoomFrame, inLobby: boolean) {
    main.dataset.phase = frame.phase;
    setPhoneGamePlaying(
      document,
      frame.phase === "running" && Boolean(frame.battle) && !display,
    );
    battleSection.hidden = inLobby || frame.phase === "over";
    live.element.hidden = inLobby;
  }

  function updateMenu(
    frame: RoomFrame,
    isHost: boolean,
    resultConfirmed: boolean,
    fighter: number,
    settings: FuseParticlesSettings,
  ) {
    menu.update({
      canLobby:
        isHost && !display && (frame.phase === "running" || resultConfirmed),
      display,
      touch: settings.display || matchMedia("(pointer: coarse)").matches,
      spectator: display || fighter < 0,
    });
  }

  function showBattle(frame: RoomFrame, fighter: number) {
    if (frame.phase === "running" && frame.battle) {
      arena.render(
        frame.battle,
        frame.fighters.map((seat) => seat.name),
        display ? -1 : fighter,
      );
      commands.update(frame.battle, display ? -1 : fighter, frame.matchId);
    }
  }

  return { showRoomScreen, updateMenu, showBattle, showResults };
}
