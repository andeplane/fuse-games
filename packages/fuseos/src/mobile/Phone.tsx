import { useEffect, useRef, useState } from "react";
import type { PortalGame } from "fuse-ui/portal";
import { PHONE_GAME_HOME, PHONE_GAME_PLAYING } from "fuse-ui/embedded";
import { fuseSoundtrack } from "../winamp/fuseTracks";
import type { WebampPlayer } from "../winamp/webampPlayer";
import type { PhoneNavigation, WelcomePreference } from "./phoneNavigation";
import { PhoneWelcome } from "./PhoneWelcome";
import {
  GameCarousel,
  HomeScreen,
  usePhonePages,
  type Catalogue,
  type Navigate,
} from "./GamePages";

export interface PhoneProps {
  games: readonly PortalGame[];
  base: string;
  search: string;
  createPlayer: () => Promise<WebampPlayer>;
  gameLaunched: (id: string) => void;
  navigation?: PhoneNavigation;
  welcomePreference?: WelcomePreference;
}
type Screen = "home" | "games" | "winamp" | string;

/** Keep the player mounted between screens. Only a retry or changes to playback settings recreate it. */
function usePhoneMusic({
  base,
  createPlayer,
  home,
  musicOpened,
  muted,
}: Pick<PhoneProps, "base" | "createPlayer"> & {
  home: () => void;
  musicOpened: boolean;
  muted: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const [musicState, setMusicState] = useState("loading");
  const mount = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!musicOpened) return;
    let cancelled = false;
    let player: WebampPlayer | undefined;
    const subscriptions: (() => void)[] = [];
    setMusicState("loading");
    void createPlayer()
      .then(async (created) => {
        if (cancelled) {
          created.dispose();
          return;
        }
        player = created;
        if (created.onWillClose)
          subscriptions.push(
            created.onWillClose((cancel) => {
              cancel();
              home();
            }),
          );
        subscriptions.push(
          created.onMinimize(home),
          created.onClose(() => {
            created.reopen?.();
            home();
          }),
        );
        if (muted) created.setVolume?.(0);
        created.appendTracks(fuseSoundtrack(base).map(({ track }) => track));
        if (mount.current) await created.renderInto(mount.current);
        if (!cancelled) setMusicState("ready");
      })
      .catch(() => {
        if (!cancelled) setMusicState("error");
      });
    return () => {
      cancelled = true;
      subscriptions.forEach((unsubscribe) => unsubscribe());
      player?.dispose();
    };
  }, [musicOpened, attempt, createPlayer, base, muted]);
  return { attempt, setAttempt, musicState, mount };
}

function connectGamePage(
  frame: HTMLIFrameElement,
  { games, base, launch, navigate }: Catalogue & { navigate: Navigate },
) {
  // Games share our origin. Keep their portal's top-level links inside
  // the phone so opening the catalogue never tears down the player.
  const page = frame.contentDocument;
  // A navigation within this iframe can replace a running match with a fresh landing page.
  frame.toggleAttribute(
    PHONE_GAME_PLAYING,
    !!page?.documentElement?.hasAttribute(PHONE_GAME_PLAYING),
  );
  page?.addEventListener(PHONE_GAME_HOME, () => {
    if (frame.isConnected && !frame.hidden && frame.contentDocument === page)
      navigate("home");
  });
  const root = new URL(`${base}desktop/`, frame.ownerDocument.URL);
  page?.addEventListener("click", (click) => {
    const anchor = (click.target as Element | null)?.closest?.("a");
    if (!anchor || anchor.target !== "_top") return;
    const destination = new URL(anchor.href);
    if (
      destination.origin !== root.origin ||
      destination.pathname !== root.pathname
    )
      return;
    const game = games.find(
      (entry) => entry.id === destination.searchParams.get("open"),
    );
    click.preventDefault();
    if (game) launch(game);
    else navigate("games");
  });
}

function MusicPane({
  screen,
  player,
}: {
  screen: Screen;
  player: ReturnType<typeof usePhoneMusic>;
}) {
  const { attempt, setAttempt, musicState, mount } = player;
  return (
    <section
      className="phone-music"
      hidden={screen !== "winamp" && musicState !== "loading"}
      data-background-loading={screen !== "winamp" && musicState === "loading"}
      aria-hidden={screen !== "winamp"}
      aria-label="Winamp"
    >
      {musicState !== "ready" ? (
        <div role="status">
          {musicState === "error" ? (
            <>
              <p>Winamp could not start.</p>
              <button onClick={() => setAttempt(attempt + 1)}>Try again</button>
            </>
          ) : (
            "Starting Winamp…"
          )}
        </div>
      ) : null}
      <div className="phone-webamp" ref={mount} />
    </section>
  );
}
function initialScreen(games: PhoneProps["games"], value: string | undefined) {
  return value &&
    (["home", "games", "winamp", "about"].includes(value) ||
      games.some((game) => game.id === value))
    ? value
    : "home";
}

/** A single player lives above navigation: minimizing or opening a game never disposes its audio. */
export function Phone({
  games,
  base,
  search,
  createPlayer,
  gameLaunched,
  navigation,
  welcomePreference,
}: PhoneProps) {
  const initial =
    navigation?.read() ??
    new URLSearchParams(search).get("open")?.split(",")[0];
  const [screen, setScreen] = useState<Screen>(initialScreen(games, initial));
  const [musicOpened, setMusicOpened] = useState(initial === "winamp");
  const [welcome, setWelcome] = useState(() =>
    welcomePreference ? !welcomePreference.seen() : false,
  );
  const paging = usePhonePages(screen);
  const navigate = (value: string) => {
    navigation?.push(value);
    setScreen(value);
    if (value === "winamp") setMusicOpened(true);
    const game = games.find((entry) => entry.id === value);
    if (game) setActiveGame(game);
  };
  const [activeGame, setActiveGame] = useState(() =>
    games.find((game) => game.id === initial),
  );
  const selected = games.find((game) => game.id === screen);
  const muted = new URLSearchParams(search).has("mute");
  const home = () => {
    if (screen !== "home") navigate("home");
  };
  const dismissWelcome = () => {
    welcomePreference?.dismiss();
    setWelcome(false);
  };
  useEffect(
    () =>
      navigation?.subscribe(() => {
        const next = initialScreen(games, navigation.read());
        setScreen(next);
        if (next === "winamp") setMusicOpened(true);
        const game = games.find((entry) => entry.id === next);
        if (game) setActiveGame(game);
      }),
    [navigation, games],
  );

  const player = usePhoneMusic({
    base,
    createPlayer,
    home,
    musicOpened,
    muted,
  });
  const launch = (game: PortalGame) => {
    gameLaunched(game.id);
    setActiveGame(game);
    navigate(game.id);
  };
  return (
    <div className={`phone-shell ${screen === "home" ? "phone-home" : ""}`}>
      <div className="phone-display">
        <header className="phone-status" hidden={screen !== "home"}>
          <span>Fuse</span>
          <span>Games & music</span>
          <svg
            width="47"
            height="14"
            viewBox="0 0 47 14"
            fill="currentColor"
            aria-label="Connected"
          >
            <path d="M0 10h3v4H0zm5-3h3v7H5zm5-3h3v10h-3zm5-3h3v13h-3z" />
            <rect
              x="25"
              y="2"
              width="18"
              height="10"
              rx="3"
              fill="none"
              stroke="currentColor"
            />
            <path d="M28 5h12v4H28zm16 0h3v4h-3z" />
          </svg>
        </header>
        {screen === "home" ? (
          <HomeScreen
            games={games}
            base={base}
            launch={launch}
            navigate={navigate}
            setMusicOpened={setMusicOpened}
            paging={paging}
          />
        ) : null}
        {screen === "games" ? (
          <GameCarousel
            games={games}
            base={base}
            launch={launch}
            paging={paging}
          />
        ) : null}
        {musicOpened ? <MusicPane screen={screen} player={player} /> : null}
        {activeGame ? (
          <iframe
            key={activeGame.id}
            className="phone-game"
            data-fui-phone-game=""
            hidden={!selected}
            title={activeGame.name}
            src={`${base}${activeGame.path}${muted ? "?mute" : ""}`}
            allow="autoplay; fullscreen; gamepad"
            onLoad={(event) =>
              connectGamePage(event.currentTarget, {
                games,
                base,
                launch,
                navigate,
              })
            }
          />
        ) : null}
        {screen === "about" ? (
          <main className="phone-about">
            <h1>About Fuse Games</h1>
            <p>
              A collection of vibe-coded games, built on shared libraries for
              multiplayer, rooms and accounts.
            </p>
            <h2>Every game on Home</h2>
            <p>
              Swipe between app pages, or open Games to browse screenshots and
              pick something to play.
            </p>
            <h2>Your music comes along</h2>
            <p>
              Open Winamp to play Fuse Radio. Press the Home button to keep
              listening while you browse and play.
            </p>
            <h2>Find your way back</h2>
            <p>
              Each app has its own link. Browser Back and Forward work, and
              refreshing reopens the same app. A live game or music playback may
              need to reconnect or restart after refreshing.
            </p>
            <button onClick={() => setWelcome(true)}>Show welcome again</button>
          </main>
        ) : null}
      </div>
      <nav className="phone-navigation" aria-label="Phone navigation">
        <button className="phone-home-button" onClick={home} aria-label="Home">
          <span aria-hidden="true" />
        </button>
      </nav>
      {welcome ? <PhoneWelcome dismiss={dismissWelcome} /> : null}
    </div>
  );
}
