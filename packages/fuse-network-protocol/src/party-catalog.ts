import { isRecord } from "./fields.js";

/** Cup choices shared by the host editor, game adapters and admission checks. */
export interface PartyGame {
  id: string;
  name: string;
  unit: string;
  goal: string;
  keys: string;
  touch: string;
  /** Human players only. A display never occupies a seat. */
  counts: readonly number[];
  timed: boolean;
  presets: readonly { id: string; label: string }[];
}

export interface PartyPick {
  gameId: string;
  /** Completed scoring units, including draws, independent of native win targets. */
  rounds: number;
  /** Zero selects counted play. Otherwise finish the active round at the target. */
  minutes: number;
  preset: string;
}

const all: readonly number[] = [2, 3, 4, 5];
const pairs: readonly number[] = [2, 4];
const catalog: readonly (PartyGame & { rounds: number })[] = [
  {
    id: "fuse-freight",
    name: "Fuse Freight",
    unit: "round",
    rounds: 8,
    goal: "Collect wagons and deliver the most at either dock.",
    keys: "A / D or ← / → to steer",
    touch: "Hold ◀ or ▶ to steer",
    counts: all,
    timed: true,
    presets: [
      { id: "standard", label: "75 seconds" },
      { id: "short", label: "60 seconds" },
      { id: "long", label: "90 seconds" },
    ],
  },
  {
    id: "fuse-surge",
    name: "Fuse Surge",
    unit: "round",
    rounds: 10,
    goal: "Jump low waves and duck high ones. Stay on the deck.",
    keys: "W to jump, S to duck",
    touch: "Hold Jump for height or Duck to dive",
    counts: all,
    timed: true,
    presets: [
      { id: "standard", label: "Standard · 60 seconds" },
      { id: "chill", label: "Chill · 60 seconds" },
      { id: "frantic", label: "Frantic · 60 seconds" },
    ],
  },
  {
    id: "fuse-riders",
    name: "Fuse Riders",
    unit: "round",
    rounds: 15,
    goal: "Avoid trails and blasts to be the last rider alive.",
    keys: "A / D to steer, hold Space to charge and release to fire",
    touch: "Steer with ◀ ▶ and hold then release Fire",
    counts: all,
    timed: true,
    presets: [
      { id: "standard", label: "Rotating arenas" },
      { id: "classic", label: "Classic" },
      { id: "wrap", label: "Wrap" },
    ],
  },
  {
    id: "fuse-bombers",
    name: "Fuse Bombers",
    unit: "round",
    rounds: 7,
    goal: "Protect your castle. Last standing or most health wins.",
    keys: "WASD to fly, press Space for each shot",
    touch: "Fly with the pad and tap Fire",
    counts: all,
    timed: true,
    presets: [{ id: "standard", label: "Standard" }],
  },
  {
    id: "ball-bros",
    name: "Ball Bros",
    unit: "round",
    rounds: 5,
    goal: "Deflect balls and keep your core alive.",
    keys: "A / D to orbit, W / S to reach, Space to launch",
    touch: "Orbit with ◀ ▶, reach with Out / In and tap Launch",
    counts: all,
    timed: true,
    presets: [
      { id: "standard", label: "Crossfire" },
      { id: "classic", label: "Classic Circuit" },
      { id: "ricochet", label: "Ricochet" },
    ],
  },
  {
    id: "elasto-fuse",
    name: "Elasto Fuse",
    unit: "track",
    rounds: 5,
    goal: "Collect every apple and reach the flower first.",
    keys: "W / S for gas and brake, A / D to rotate, Space to turn",
    touch: "Hold Gas or Brake, rotate with ⟲ ⟳ and tap Turn",
    counts: all,
    timed: true,
    presets: [
      { id: "standard", label: "Beginner tracks" },
      { id: "random", label: "Random tracks" },
    ],
  },
  {
    id: "fuse-choppers",
    name: "Fuse Choppers",
    unit: "race",
    rounds: 8,
    goal: "Reach the exit first or be the last pilot flying.",
    keys: "Hold Space to climb, A / D to steer, F to fire",
    touch: "Hold Lift to climb, steer with ◀ ▶ and tap Fire",
    counts: all,
    timed: true,
    presets: [
      { id: "standard", label: "Power-ups on" },
      { id: "no-power-ups", label: "Power-ups off" },
    ],
  },
  {
    id: "fuse-drivers",
    name: "Fuse Drivers",
    unit: "race",
    rounds: 3,
    goal: "Finish four laps first. If nobody finishes in five minutes, everyone ties.",
    keys: "W for gas, A / D to steer, Space for nitro, E for items in Battle",
    touch: "Hold Gas while steering and tap Nitro or Item in Battle",
    counts: all,
    timed: false,
    presets: [
      { id: "standard", label: "Classic" },
      { id: "battle", label: "Battle" },
    ],
  },
  {
    id: "fuse-volley",
    name: "Fuse Volley",
    unit: "match",
    rounds: 3,
    goal: "Send the ball over the net in three touches or fewer.",
    keys: "A / D to run, hold Space to jump higher",
    touch: "Slide on the left pad and hold Jump for height",
    counts: pairs,
    timed: false,
    presets: [
      { id: "standard", label: "Quick · to 11" },
      { id: "classic", label: "Classic · to 15" },
    ],
  },
  {
    id: "fuseball",
    name: "Fuseball",
    unit: "match",
    rounds: 3,
    goal: "Score three times in the goal of your own colour.",
    keys: "A / D to run, Space to jump or air-jump",
    touch: "Run with the stick and tap Jump again in the air",
    counts: pairs,
    timed: false,
    presets: [
      { id: "standard", label: "Gridlock / Mainframe" },
      { id: "alternate", label: "Downlink / Backbone" },
    ],
  },
  {
    id: "fusemania",
    name: "Fusemania",
    unit: "song",
    rounds: 3,
    goal: "Match arrows on the beat and hold long notes to the end.",
    keys: "Use the arrow keys by default, Space in Battle for items",
    touch: "Tap the four arrow pads, use Item in Battle",
    counts: all,
    timed: false,
    presets: [
      { id: "standard", label: "Score" },
      { id: "battle", label: "Battle" },
    ],
  },
  {
    id: "graveyard-shift",
    name: "Graveyard Shift",
    unit: "shift",
    rounds: 6,
    goal: "Catch ghosts and stand still at a gold shrine to bank energy.",
    keys: "WASD to move, hold J to vacuum, Space for a pulse",
    touch: "Move with the pad, hold Vacuum and tap Air Pulse",
    counts: all,
    timed: true,
    presets: [{ id: "standard", label: "90 seconds" }],
  },
  {
    id: "hook-havok",
    name: "Hook Havok",
    unit: "round",
    rounds: 10,
    goal: "Hook rivals for points and avoid falling. Highest score wins.",
    keys: "A / D to move, Space to jump, hold left click to hook",
    touch: "Slide up on Move to jump, drag and hold Aim to hook",
    counts: all,
    timed: true,
    presets: [
      { id: "standard", label: "Hook Score · Crossroads" },
      { id: "spire", label: "Hook Score · Neon Spire" },
      { id: "belfry", label: "Hook Score · Lantern Belfry" },
    ],
  },
  {
    id: "killer-fuse",
    name: "Killer Fuse",
    unit: "game",
    rounds: 3,
    goal: "Fill the hive, ride the snail home or defeat their queen three times.",
    keys: "A / D to move, Space to jump or flap, X to attack",
    touch: "Slide to move, tap Flap or Attack",
    counts: all,
    timed: true,
    presets: [
      { id: "standard", label: "Rotate · AI fills teams" },
      { id: "day", label: "Day · AI fills teams" },
      { id: "dusk", label: "Dusk · AI fills teams" },
      { id: "night", label: "Night · AI fills teams" },
    ],
  },
];

export const partyGames: readonly PartyGame[] = catalog;

export function partyGame(id: string): PartyGame | undefined {
  return partyGames.find((game) => game.id === id);
}

export function defaultPick(gameId: string, players: number): PartyPick {
  const game = catalog.find((candidate) => candidate.id === gameId);
  if (!game) throw new RangeError("Unknown party game");
  // A lone host previews the two-player suggestion. Never adjust a locked pick.
  const extra =
    gameId === "fuse-bombers" && all.includes(players) ? players - 2 : 0;
  return {
    gameId,
    rounds: game.rounds + extra,
    minutes: 0,
    preset: "standard",
  };
}

const pickKeys = ["gameId", "rounds", "minutes", "preset"] as const;
const MAX_ROUNDS = 30;
const MAX_MINUTES = 30;
export const DOUBLES_PLAYERS = 4;
export const PARTNER_ROTATION = DOUBLES_PLAYERS - 1;
const doublesGames = new Set(["fuseball", "fuse-volley"]);
export const isDoublesGame = (id: string): boolean => doublesGames.has(id);

function boundedInteger(
  value: unknown,
  bounds: { min: number; max: number },
): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= bounds.min &&
    value <= bounds.max
  );
}

function validRounds(
  game: PartyGame,
  players: number,
  rounds: unknown,
): boolean {
  if (!boundedInteger(rounds, { min: 1, max: MAX_ROUNDS })) return false;
  // In doubles every player partners each other player once per rotation.
  return (
    players !== DOUBLES_PLAYERS ||
    !isDoublesGame(game.id) ||
    rounds % PARTNER_ROTATION === 0
  );
}

function validMinutes(game: PartyGame, minutes: unknown): boolean {
  return (
    boundedInteger(minutes, { min: 0, max: MAX_MINUTES }) &&
    (game.timed || minutes === 0)
  );
}

/** Bound both fields even when one is dormant. Matches with no reliable clock use counts only. */
export function validPick(raw: unknown, players: number): raw is PartyPick {
  if (!isRecord(raw)) return false;
  const fields = Object.keys(raw);
  if (
    fields.length !== pickKeys.length ||
    !pickKeys.every((key) => fields.includes(key))
  )
    return false;
  const { gameId, rounds, minutes, preset } = raw;
  const game = typeof gameId === "string" ? partyGame(gameId) : undefined;
  return (
    !!game &&
    game.counts.includes(players) &&
    validRounds(game, players, rounds) &&
    validMinutes(game, minutes) &&
    game.presets.some((choice) => choice.id === preset)
  );
}

export function defaultPlaylist(players: number): PartyPick[] {
  return [
    "fuse-freight",
    "fuse-surge",
    "fuse-riders",
    "fuse-bombers",
    "ball-bros",
  ].map((id) => defaultPick(id, players));
}
