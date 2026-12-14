import {
  backOnEscape,
  button,
  createBackButton,
  createMainMenu,
  createPageHeader,
  elementsFor,
  type PortalGame,
} from "fuse-ui";

interface HomeOptions {
  document: Document;
  games: readonly PortalGame[];
  base: string;
  muted: boolean;
  navigate(url: string): void;
  gameLaunched(id: string): void;
  openGames(): void;
  closeGames(): void;
}

/** The front door and Single Game picker share the same build-time catalogue as FuseOS. */
export function createHome(options: HomeOptions) {
  const { document, games, base, muted } = options;
  const el = elementsFor(document);
  const suffix = muted ? "?mute" : "";
  const host = button("Host Party", "", document);
  const join = button("Join Party", "", document);
  const single = button("Single Game", "", document);
  const party = (action: "host" | "join") =>
    options.navigate(`${base}party/?${action}=1${muted ? "&mute" : ""}`);
  host.onclick = () => party("host");
  join.onclick = () => party("join");

  const menu = createMainMenu({
    document,
    title: "Fuse Games",
    description: "Play a Cup across games with 2–5 players.",
    play: [host, join, single],
    howToPlay: {
      goal: "Earn the most points across the games in a Cup.",
      controlsTitle: "Choose how to play",
      keycaps: false,
      controls: [
        {
          keys: "Host Party",
          action: "Pick games and rules, then share your code or QR.",
        },
        { keys: "Join Party", action: "Enter the party code and take a seat." },
        {
          keys: "Single Game",
          action: "Pick a game to play on its own, solo or with friends.",
        },
      ],
      rules: [
        "Play on your own screens or use phones as controllers with a shared TV.",
        "Keep your seat across games. Reach the round target or finish the round in progress when time runs out.",
        "Beat a rival for 2 points or tie for 1. Round points decide each game. Game placements award Cup points the same way.",
      ],
    },
  });
  let opener = menu.play;
  const browse = menu.addEntry("All Games", () => {
    opener = browse;
    options.openGames();
  });
  single.onclick = () => {
    opener = single;
    options.openGames();
  };
  menu.addEntry("FuseOS", () => options.navigate(`${base}desktop/${suffix}`));

  const gameLink = (game: PortalGame, featured: boolean) => {
    const link = el("a", "", "home-game");
    link.href = `${base}${game.path}${suffix}`;
    link.onclick = () => options.gameLaunched(game.id);
    link.style.setProperty("--accent", game.accent);
    if (game.screenshot) {
      const image = el("img");
      image.src = `${base}${game.screenshot}`;
      image.alt = "";
      image.loading = featured ? "eager" : "lazy";
      image.decoding = "async";
      link.append(image);
    }
    link.append(el("strong", game.name));
    if (!featured) link.append(el("span", game.tagline));
    return link;
  };
  const front = el("main", "", "home-stage");
  const featured = el("nav", "", "home-featured");
  featured.setAttribute("aria-label", "Featured games");
  for (const id of [
    "fuse-freight",
    "fuse-surge",
    "fuse-riders",
    "fuse-drivers",
  ]) {
    const game = games.find((entry) => entry.id === id);
    if (game) featured.append(gameLink(game, true));
  }
  front.append(menu.element, featured);

  const catalogue = el("main", "", "fui-page home-catalogue");
  const back = createBackButton({ document, onBack: options.closeGames });
  const head = createPageHeader({ document, title: "All Games", back });
  const grid = el("nav", "", "home-grid");
  grid.setAttribute("aria-label", "Choose a game");
  grid.append(...games.map((game) => gameLink(game, false)));
  catalogue.append(head.element, grid);
  catalogue.hidden = true;
  backOnEscape(back, { document });

  return {
    front,
    catalogue,
    showGames(open: boolean) {
      front.hidden = open;
      catalogue.hidden = !open;
      (open ? back : opener).focus();
    },
  };
}
