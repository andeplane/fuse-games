import {
  SCORINGS,
  blobsFor,
  isFormat,
  isBotLevel,
  type BotLevel,
  type Format,
  type Scoring,
} from "../engine/index.js";

const plain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const MAX_WATCHERS = 5;

export interface Settings {
  /** One shared screen with phones as controllers. */
  display: boolean;
  /** `rally`: every rally scores, first to 11. `classic`: only the serving side scores, first to 15. */
  scoring: Scoring;
  /** How well bots play: 0 easy, 1 normal, 2 hard. */
  bot: BotLevel;
  /**
   * One on one (two seats), two a side on the wide court (four), three a side on the big court (six), or three teams of
   * two playing king of the court (six).
   */
  format: Format;
}
export const DEFAULT_SETTINGS: Settings = {
  display: false,
  scoring: "rally",
  bot: 1,
  format: "1v1",
};
const SETTING_KEYS = ["display", "scoring", "bot", "format"];
/** Seats a match under `settings` takes: one a blob. */
export const seatsFor = (settings: Settings): number =>
  blobsFor(settings.format);
/** The settings boundary, for a logged entry, a command and a checkpoint alike: exactly the four fields, each checked. */
export function parseSettings(raw: unknown): Settings | undefined {
  if (!plain(raw)) return;
  const keys = Object.keys(raw);
  if (
    keys.length !== SETTING_KEYS.length ||
    !SETTING_KEYS.every((key) => Object.hasOwn(raw, key))
  )
    return;
  const { display, scoring, bot, format } = raw;
  if (
    typeof display !== "boolean" ||
    !isFormat(format) ||
    !SCORINGS.some((known) => known === scoring) ||
    !isBotLevel(bot)
  )
    return;
  return { display, scoring: scoring as Scoring, bot, format };
}
