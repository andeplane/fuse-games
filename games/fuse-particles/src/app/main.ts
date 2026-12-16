import { createTopBar } from "fuse-ui";
import { setPhoneGamePlaying } from "fuse-ui/embedded";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { requestedRoomSlot } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import "fuse-ui/social.css";
import {
  observeConfirmedPlay,
  startGameAnalytics,
  createPlayMetrics,
} from "fuse-ui/play-metrics";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "./fuseParticles.css";
import { createArena, TEAM_COLORS } from "./arena.js";
import { createBattleCharts } from "./charts.js";
import { createCommands } from "./commands.js";
import { createFuseParticlesLobby } from "./lobby.js";
import QRCode from "qrcode";
import {
  PeerTransport,
  createEndpoints,
  createRoom,
  installRoomLifecycle,
  validRoomCode,
} from "fuse-network-fe";
import { MAX_PACKET_BYTES, uuid } from "fuse-netcode";
import {
  createAppPortal,
  createGameMenu,
  createInviteCard,
  createLandingCard,
  createNameEntry,
  createNotice,
  createResultsScreen,
  el,
  enterSolo,
} from "fuse-ui";
import {
  DEFAULT_SETTINGS,
  fuseParticlesGame,
  seatName,
  type FuseParticlesSettings,
} from "../game/index.js";
import { dueReports, sendReport } from "./reports.js";
import {
  FuseParticlesRuntime,
  type FuseParticlesCallbacks,
} from "./runtime.js";
import {
  NOT_OPEN,
  keys,
  roomFailure,
  safeStore,
  sessionFor,
} from "./session.js";

const GAME = fuseParticlesGame.id;
const analytics = startGameAnalytics(GAME);
const reportPlay = createPlayMetrics(analytics.track, () => performance.now());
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
const secret = () => uuid().replaceAll("-", "") + uuid().replaceAll("-", "");

const app = document.querySelector<HTMLElement>("#app")!;
function header(extra: HTMLElement[] = []): HTMLElement {
  const bar = el("header", "", "fuseParticles-top"),
    brand = el("a", "", "fuseParticles-brand");
  brand.href = endpoints.appUrl();
  brand.append(el("span", "FUSEPARTICLES"));
  // Every game opens the app portal top left; it lists the games that have a portal.json.
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  bar.append(portal.element, brand, social.element(), ...extra);
  return createTopBar({ element: bar, gameId: GAME });
}

function landing(): void {
  const card = createLandingCard({
    howToPlay: {
      goal: GOAL,
      controls: CONTROLS,
      touchControls: TOUCH_CONTROLS,
    },
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSEPARTICLES",
    tagline:
      "Upgrade your swarm, capture territory and outlast every rival core.",
    soloText: "PLAY SOLO VS BOTS",
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      location.href = endpoints.appUrl(`?room=${room.code}`);
    },
    onSolo: () => {
      enterSolo(window, endpoints.appUrl("?solo=1"), () => room(true));
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = endpoints.appUrl(`?room=${code}`);
    },
  });
  const back = el("a", "All games", "fuseParticles-back");
  back.href = import.meta.env.BASE_URL;
  app.replaceChildren(header([back]), card.element);
}

const GOAL =
  "Particles spawn automatically. Earn gold from kills and territory, then spend it on upgrades and towers. The last core standing wins.";
const CONTROLS = [
  {
    keys: "Q / W / E / A / S",
    action: "Open Build, Research, Upgrades, Abilities or Towers",
  },
  { keys: "1–8", action: "Use a numbered command in the open panel" },
  {
    keys: "Click",
    action: "Select a tower site on the map or in the site picker",
  },
];
const TOUCH_CONTROLS = [
  { keys: "Tap a category", action: "Open its commands" },
  { keys: "Tap a site", action: "Choose where to build or upgrade a tower" },
];

function room(solo: boolean) {
  const session = sessionFor(
    location.search,
    store,
    GAME,
    validRoomCode,
    secret,
  );
  if (session.kind === "invalid" || session.kind === "landing") {
    app.replaceChildren(header(), el("p", "Invalid room code"));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO";
  const display = session.kind === "room" && session.role === "display";
  let me = "",
    host = solo;
  let settings: FuseParticlesSettings = {
    ...DEFAULT_SETTINGS,
    display:
      session.kind === "room" &&
      session.role === "host" &&
      store.getItem(names.shared) === "1",
  };
  let lastFrame: Parameters<FuseParticlesCallbacks["state"]>[0] | undefined;
  let resultKey = "";
  const sent = new Set<string>();
  const leave = () => {
    setPhoneGamePlaying(document, false);
    runtime.stop();
    location.href = endpoints.appUrl();
  };
  const status = createNotice({ className: "fuseParticles-room-status" });
  const live = createNotice({ className: "fuseParticles-status" });
  const menu = createGameMenu({
    controls: CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
    onLobby: () => runtime.command({ type: "action", action: "lobby" }),
    onLeave: leave,
  });
  const lobby = el("section", "", "fuseParticles-lobby");
  const nameEntry = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    onSubmit: (name) => {
      store.setItem(names.name, name);
      runtime.command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
    buttonText: "Join",
  });
  const invite = solo
    ? undefined
    : createInviteCard({
        code,
        link: endpoints.appUrl(`?room=${code}`),
        qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
      });
  const mapPreview = createArena();
  const main = el("main", "", "fuseParticles-room");
  if (!solo) main.append(nameEntry.form);
  main.append(lobby);
  nameEntry.form.hidden = display;
  const lobbyUi = createFuseParticlesLobby({
    element: lobby,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    mainMenuHref: endpoints.appUrl(query.has("mute") ? "?mute" : ""),
    status: status.element,
    settings,
    teamColors: TEAM_COLORS,
    preview: {
      element: mapPreview.element,
      render: (battle) => mapPreview.render(battle, []),
    },
    command: (command) => runtime.command(command),
    now: () => performance.now(),
    ...(invite && {
      online: {
        display,
        join: nameEntry.form,
        invite: invite.element,
        playerName: () => social.playerName(undefined) ?? undefined,
        friends: social.friends,
        openTv: () =>
          window.open(
            endpoints.appUrl(`?room=${code}&display=1`),
            "_blank",
            "noopener",
          ),
        rememberTv: (enabled) =>
          store.setItem(names.shared, enabled ? "1" : "0"),
      },
    }),
  });
  const battleSection = el("section", "", "fp-match");
  const arena = createArena({ fill: true });
  const commands = createCommands((action) => runtime.play(action), arena);
  battleSection.append(arena.element, commands.element);
  arena.setCommandPanel(commands.element);
  const results = createResultsScreen({
    document,
    onBack: leave,
    backText: "Leave",
    onAction: (id) =>
      runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  main.append(battleSection, results.element);
  battleSection.hidden = true;
  app.replaceChildren(header([live.element, menu.element]), main);
  type RoomFrame = Parameters<FuseParticlesCallbacks["state"]>[0];

  function recordPlay(frame: RoomFrame) {
    observeConfirmedPlay(
      reportPlay,
      frame,
      () => runtime.confirmedFrame(),
      (confirmed) => ({
        matchId: confirmed.matchId,
        round: confirmed.round,
        roundActive: confirmed.phase === "running",
        roundEnded: confirmed.phase === "over",
        active: confirmed.phase === "running",
        ended: confirmed.phase === "over",
        seated: confirmed.players.some((seat) => seat.id === me) && !display,
        playerCount: confirmed.fighters.length || confirmed.players.length,
        botCount: (confirmed.fighters.length
          ? confirmed.fighters
          : confirmed.players
        ).filter((seat) => seat.bot).length,
        mode: solo ? "solo" : settings.display ? "shared" : "online",
      }),
    );
  }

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

  function showResults(
    frame: RoomFrame,
    state: ReturnType<typeof runtime.roomState>,
    resultConfirmed: boolean,
    isHost: boolean,
  ) {
    if (frame.phase === "over" && frame.battle) {
      const battle = frame.battle;
      const nextKey = `${frame.matchId}:${state?.decidedTick}:${battle.winner}:${battle.cores.map((core) => [core.hp, core.kills])}`;
      if (nextKey !== resultKey) {
        resultKey = nextKey;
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
                  battle.cores.filter(
                    (core) => core.hp > battle.cores[index]!.hp,
                  ).length,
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

  function reportResults(
    state: ReturnType<typeof runtime.roomState>,
    confirmedTick: number,
  ) {
    if (!display && state && (session.kind === "room" || social.isSignedIn()))
      for (const report of dueReports(state, me, confirmedTick, sent)) {
        sent.add(report.key);
        void sendReport(
          endpoints.apiUrl(
            `/api/games/${GAME}/${session.kind === "room" ? `rooms/${code}` : "me"}/${report.path}`,
          ),
          report,
          {
            fetch: social.reportFetch,
            ...(session.kind === "room" ? { roomToken: session.token } : {}),
          },
        );
      }
  }

  const callbacks: FuseParticlesCallbacks = {
    ready(id, manager) {
      me = id;
      host = manager;
    },
    status(text) {
      const shown = roomFailure(text);
      if (!solo || shown !== text)
        status.show(shown, shown === text ? "info" : "error");
      live.show(shown, shown === text ? "info" : "error");
    },
    ended() {
      setPhoneGamePlaying(document, false);
      status.show("Room ended", "error");
      live.show("Room ended", "error");
    },
    event() {},
    state(frame, roomSettings) {
      lastFrame = frame;
      settings = roomSettings;
      const isHost = host || frame.managerId === me;
      const inLobby = frame.phase === "lobby";
      const state = runtime.roomState();
      const confirmedTick = runtime.confirmedTick();
      const resultConfirmed =
        state?.stage === "over" && state.decidedTick <= confirmedTick;
      const fighter = frame.fighters.findIndex((seat) => seat.id === me);
      lobbyUi.update(frame, roomSettings, me, isHost);
      recordPlay(frame);
      showRoomScreen(frame, inLobby);
      updateMenu(frame, isHost, resultConfirmed, fighter);
      showBattle(frame, fighter);
      showResults(frame, state, resultConfirmed, isHost);
      reportResults(state, confirmedTick);
    },
  };
  const runtime = new FuseParticlesRuntime(
    code,
    settings,
    callbacks,
    session.kind === "room"
      ? {
          transport: (events) =>
            social.transport(
              code,
              session.token,
              events,
              (events) =>
                new PeerTransport(code, session.token, events, {
                  apiUrl: endpoints.apiUrl,
                  gameId: GAME,
                  maxFastBytes: MAX_PACKET_BYTES,
                }),
            ),
          displayOnly: display,
        }
      : {
          humanName: social.playerName(store.getItem(names.name)) ?? undefined,
          autoStartSolo: false,
        },
  );
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      setPhoneGamePlaying(document, false);
      lobbyUi.dispose();
      menu.dispose();
    },
    reload: () => location.reload(),
  });
  document.addEventListener("keydown", (event) => {
    if (
      lastFrame?.phase !== "running" ||
      display ||
      playtestInputBlocked(document) ||
      document.querySelector("dialog[open]") ||
      menu.isOpen() ||
      event.repeat ||
      (event.target instanceof HTMLElement &&
        event.target.closest("input,select,textarea,[contenteditable]"))
    )
      return;
    if (commands.key(event.key.toLowerCase())) event.preventDefault();
  });
  runtime.start();
}

const query = new URLSearchParams(location.search);
if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing();
