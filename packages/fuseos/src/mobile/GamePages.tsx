import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PortalGame } from "fuse-ui/portal";
function AppIcon({ game, base }: { game: PortalGame; base: string }) {
  return (
    <span
      aria-hidden="true"
      className="phone-app-icon"
      style={{ background: game.accent }}
    >
      {game.icon ? <img src={`${base}${game.icon}`} alt="" /> : game.mark}
    </span>
  );
}

export function usePhonePages(screen: string) {
  const pages = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  useLayoutEffect(() => {
    if (screen === "home" && pages.current)
      pages.current.scrollTo({
        left: page * pages.current.clientWidth,
        behavior: "instant",
      });
  }, [screen]);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const carousel = useRef<HTMLDivElement>(null);
  const gameDots = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (screen === "games" && carousel.current)
      carousel.current.scrollTo({
        left: carouselIndex * carousel.current.clientWidth,
        behavior: "instant",
      });
  }, [screen]);
  useLayoutEffect(() => {
    const dots = gameDots.current;
    const active = dots?.querySelector<HTMLButtonElement>("[aria-current]");
    if (dots && active)
      dots.scrollLeft =
        active.offsetLeft - (dots.clientWidth - active.offsetWidth) / 2;
  }, [screen, carouselIndex]);
  return {
    pages,
    page,
    setPage,
    carousel,
    gameDots,
    carouselIndex,
    setCarouselIndex,
  };
}
export type Catalogue = {
  games: readonly PortalGame[];
  base: string;
  launch: (game: PortalGame) => void;
};
export type Navigate = (value: string) => void;

export function HomeScreen({
  games,
  base,
  launch,
  navigate,
  setMusicOpened,
  paging,
}: Catalogue & {
  navigate: Navigate;
  setMusicOpened: (value: boolean) => void;
  paging: ReturnType<typeof usePhonePages>;
}) {
  const { pages, page, setPage } = paging;
  return (
    <main className="phone-homescreen">
      <h1>Fuse Games</h1>
      <div
        className="phone-pages"
        ref={pages}
        onScroll={(event) => {
          const el = event.currentTarget;
          setPage(Math.round(el.scrollLeft / el.clientWidth));
        }}
      >
        {Array.from(
          { length: Math.ceil((games.length + 3) / 12) },
          (_, index) => (
            <div
              className="phone-apps"
              key={index}
              role="group"
              aria-label={`Apps page ${index + 1}`}
            >
              {index === 0 ? (
                <>
                  <button
                    className="phone-app"
                    onClick={() => navigate("games")}
                  >
                    <span
                      className="phone-folder phone-app-icon"
                      aria-hidden="true"
                    >
                      {games.slice(0, 9).map((game) => (
                        <AppIcon key={game.id} game={game} base={base} />
                      ))}
                    </span>
                    Games
                  </button>
                  <button
                    className="phone-app"
                    onClick={() => {
                      setMusicOpened(true);
                      navigate("winamp");
                    }}
                  >
                    <span
                      className="phone-app-icon phone-winamp-icon"
                      aria-hidden="true"
                    >
                      <svg viewBox="0 0 64 64">
                        <path
                          d="M35 5 13 36h17l-4 23 25-34H33z"
                          fill="#ffcf44"
                          stroke="#fff2b9"
                          strokeWidth="2"
                        />
                      </svg>
                    </span>
                    Winamp
                  </button>
                  <button
                    className="phone-app"
                    onClick={() => navigate("about")}
                  >
                    <span
                      className="phone-app-icon phone-about-icon"
                      aria-hidden="true"
                    >
                      <svg
                        viewBox="0 0 48 48"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                      >
                        <circle cx="24" cy="24" r="17" />
                        <path d="M24 21v13m0-21v3" />
                      </svg>
                    </span>
                    About
                  </button>
                </>
              ) : null}
              {games
                .slice(index === 0 ? 0 : index * 12 - 3, (index + 1) * 12 - 3)
                .map((game) => (
                  <button
                    key={game.id}
                    className="phone-app"
                    onClick={() => launch(game)}
                  >
                    <AppIcon game={game} base={base} />
                    {game.name}
                  </button>
                ))}
            </div>
          ),
        )}
      </div>
      <nav className="phone-page-dots" aria-label="App pages">
        {Array.from(
          { length: Math.ceil((games.length + 3) / 12) },
          (_, index) => (
            <button
              key={index}
              aria-label={`Go to page ${index + 1}`}
              aria-current={page === index ? "page" : undefined}
              onClick={() =>
                pages.current?.scrollTo({
                  left: index * pages.current.clientWidth,
                  behavior: "auto",
                })
              }
            >
              <span />
            </button>
          ),
        )}
      </nav>
      <p className="phone-home-hint">Swipe for more apps</p>
    </main>
  );
}
export function GameCarousel({
  games,
  base,
  launch,
  paging,
}: Catalogue & { paging: ReturnType<typeof usePhonePages> }) {
  const { carousel, gameDots, carouselIndex, setCarouselIndex } = paging;
  return (
    <main className="phone-games">
      <h1>Games</h1>
      {games.length > 0 ? (
        <>
          <div
            className="phone-game-pages"
            ref={carousel}
            aria-label="Game screenshots"
            tabIndex={0}
            onScroll={(event) => {
              const el = event.currentTarget;
              if (el.clientWidth)
                setCarouselIndex(Math.round(el.scrollLeft / el.clientWidth));
            }}
          >
            {games.map((game, index) => (
              <GameCard
                key={game.id}
                game={game}
                base={base}
                launch={launch}
                active={index === carouselIndex}
              />
            ))}
          </div>
          <nav
            className="phone-page-dots phone-game-dots"
            aria-label="Game pages"
            ref={gameDots}
          >
            {games.map((game, index) => (
              <button
                key={game.id}
                aria-label={`Show ${game.name}`}
                aria-current={carouselIndex === index ? "page" : undefined}
                onClick={() =>
                  carousel.current?.scrollTo({
                    left: index * carousel.current.clientWidth,
                    behavior: "auto",
                  })
                }
              >
                <span />
              </button>
            ))}
          </nav>
        </>
      ) : null}
      {games.length === 0 ? <p>No games are available yet.</p> : null}
    </main>
  );
}
function GameCard({
  game,
  base,
  launch,
  active,
}: {
  game: PortalGame;
  base: string;
  launch: (game: PortalGame) => void;
  active: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [game.id]);
  return (
    <article className="phone-game-card" aria-hidden={!active}>
      {game.screenshot && !failed ? (
        <img
          className="phone-game-shot"
          src={`${base}${game.screenshot}`}
          alt={`${game.name} gameplay`}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="phone-game-shot phone-shot-fallback">
          <AppIcon game={game} base={base} />
          <span>Screenshot unavailable</span>
        </div>
      )}
      <h2>{game.name}</h2>
      <p>{game.tagline}</p>
      <button
        className="phone-play"
        tabIndex={active ? 0 : -1}
        onClick={() => launch(game)}
      >
        Play {game.name}
      </button>
    </article>
  );
}
