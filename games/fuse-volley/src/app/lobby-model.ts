import type { Format, Scoring } from "../engine/index.js";
import { seatsFor, type View } from "../online/game.js";
import type { Model, Viewer } from "./presenter.js";

/** The scoring choices in the lobby, in words a first-time player understands. */
export const SCORING_CHOICES: readonly {
  id: Scoring;
  title: string;
  blurb: string;
}[] = [
  {
    id: "rally",
    title: "QUICK · TO 11",
    blurb: "Every rally scores a point, whoever served. First to 11, win by 2.",
  },
  {
    id: "classic",
    title: "CLASSIC · TO 15",
    blurb:
      "Only the serving side can score; win a rally on the other's serve to take the serve. First to 15, win by 2.",
  },
];
/** The formats as the lobby offers them. */
export const MODE_CHOICES: readonly { format: Format; title: string }[] = [
  { format: "1v1", title: "DUEL" },
  { format: "2v2", title: "2 V 2" },
  { format: "3v3", title: "3 V 3" },
  { format: "2v2v2", title: "2 V 2 V 2" },
];
/** The team colours' names, by team: two sides, or three teams of two. */
export const TEAM_NAMES = ["CYAN", "PINK", "LIME"] as const;
export const BOT_CHOICES = [
  { level: 0, title: "EASY" },
  { level: 1, title: "NORMAL" },
  { level: 2, title: "HARD" },
] as const;

export const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

function lobbyHint(
  view: View,
  viewer: Viewer,
  count: number,
  needed: number,
  fill: number,
): string {
  if (count === 0) return "Pick a name to take a seat";
  if (!viewer.host) return "Waiting for the host to start";
  const lobbyFormat = view.settings.format,
    teams = lobbyFormat !== "1v1";
  const mode =
    MODE_CHOICES.find((choice) => choice.format === lobbyFormat)?.title ?? "";
  const colours =
    lobbyFormat === "2v2v2"
      ? "2 V 2 V 2, king of the court: seats 1 and 4 play cyan, 2 and 5 pink, 3 and 6 lime. Winners stay on, losers swap with the waiting team."
      : lobbyFormat === "3v3"
        ? "3 V 3 on one big court: seats 1, 3 and 5 play cyan, 2, 4 and 6 pink."
        : "2 V 2: seats 1 and 3 play cyan, 2 and 4 pink.";
  if (count > needed)
    return `${mode} takes ${needed} seats: pick a bigger match, or remove a bot.`;
  if (!teams && count < needed)
    return "A match needs two players: invite a friend or add a bot.";
  if (fill)
    return `${colours} START adds ${plural(fill, "bot", "bots")} for the empty ${fill === 1 ? "seat" : "seats"}.`;
  if (view.settings.display)
    return "Shared screen: open the TV screen, then every player uses a phone";
  return teams ? colours : "";
}

export function lobbyOf(
  view: View,
  viewer: Viewer,
  seats: View["seats"],
): Model["lobby"] {
  const needed = seatsFor(view.settings),
    lobbyFormat = view.settings.format,
    teams = lobbyFormat !== "1v1";
  const fill = teams && seats.length < needed ? needed - seats.length : 0;
  const lobbyNote = lobbyHint(view, viewer, seats.length, needed, fill);
  return {
    members: seats.map((seat) => ({
      id: seat.id,
      name: seat.name,
      slot: seat.slot,
      bot: seat.bot,
      connected: seat.connected || seat.bot,
      you: seat.id === viewer.me,
    })),
    watchers: view.seats.length - seats.length,
    canAddBot: viewer.host && seats.length < needed,
    removable: viewer.host ? seats.filter((s) => s.bot).map((s) => s.id) : [],
    showStart: viewer.host,
    canStart: teams
      ? seats.length >= 1 && seats.length <= needed
      : seats.length === needed,
    fill,
    editable: viewer.host,
    note: lobbyNote,
    hasBot: seats.some((seat) => seat.bot),
  };
}
