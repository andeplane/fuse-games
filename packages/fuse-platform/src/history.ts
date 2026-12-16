import {
  RoomError,
  digest,
  isPartyRoom,
  peerId,
  roomGameId,
  rateLimitAddress,
  validCode,
  validToken,
  type RoomStore,
} from "fuse-network-be";
import {
  LEGACY_GAME_ID,
  type AnyGame,
  type GameRegistration,
  type Platform,
  type PlayerResult,
} from "./game.js";
import {
  SOLO_RATING_PLAYER_ID,
  type LeaderboardEntry,
  type RatingPoint,
  type Rivalries,
} from "./rating.js";
import {
  humansOf,
  matchRecordId,
  parseMatchResult,
  plain,
  type MatchRecord,
  type MatchResult,
} from "./result.js";
import type { Account, HistoryMutation, Profile } from "./settlement.js";
import {
  feedEntry,
  historyEntry,
  formatFeedCursor,
  type FeedCursor,
  type FeedRow,
} from "./history-feed.js";
import { recordReport, reportResult } from "./history-submission.js";
export {
  parseFeedCursor,
  formatFeedCursor,
  type FeedCursor,
  type FeedRow,
} from "./history-feed.js";
export { PENDING_TTL_MS, GUEST_MATCH_TTL_MS } from "./history-submission.js";

/**
 * Match history for every game. Gameplay is peer-to-peer, so the service never sees a match: every player's device
 * reports the result it computed and a result is kept once a majority of the players named in it have reported the
 * same one.
 *
 * A result is identified by its own content, so two devices that disagree create two records rather than competing
 * for one. A forged result can therefore never displace the honest one; without a majority of its own players it stays
 * pending and expires.
 */

export interface HistoryDatabase {
  /**
   * Like RoomDatabase.transact: the operation is pure and may be retried. Credits commit atomically with the match,
   * settled by `gameId`'s registration into that game's standing.
   */
  transactMatch<T>(
    gameId: string,
    id: string,
    operation: (current: MatchRecord | undefined) => HistoryMutation<T>,
  ): Promise<T>;
  /**
   * Raw ordered rows, including unreadable records, with their storage cursors.
   */
  recentMatches(
    gameId: string,
    before: FeedCursor | undefined,
    limit: number,
  ): Promise<FeedRow[]>;
  /** Confirmed matches of an account in one game, newest first. */
  matchesFor(
    gameId: string,
    uid: string,
    before: number | undefined,
    limit: number,
  ): Promise<MatchRecord[]>;
  profile(gameId: string, uid: string): Promise<Profile | undefined>;
  /** The shared account of each of `uids` that has one, read in one batch: what a player is called and wears. */
  accounts(uids: readonly string[]): Promise<Map<string, Account>>;
  leaderboard(gameId: string, uid?: string): Promise<LeaderboardEntry[]>;
  rank(gameId: string, elo: number): Promise<number>;
  rivals(gameId: string, uid: string): Promise<Rivalries>;
  /** The account's name in every game. */
  setUsername(uid: string, username: string, at: number): Promise<void>;
}

export const HISTORY_PAGE = 20;
const RENAMES_PER_HOUR = 20,
  SUBMISSIONS_PER_HOUR = 40,
  SUBMISSIONS_PER_ADDRESS_PER_HOUR = 240,
  LINKS_PER_HOUR = 30,
  READS_PER_HOUR = 300;

/** A seat proven by its room token, in a room of `gameId`. Only GameHistory.admit and admitSolo make one. */
export interface Reporter {
  gameId: string;
  code: string;
  rider: string;
  incarnation: string;
  mode?: "solo" | "multiplayer";
}
/**
 * What anyone may see of a confirmed game: every player's stats, which seat was the caller's own, and the public id
 * of every seat an account owns (for adding that player as a friend). Never a room code, never an account id itself,
 * never a round receipt.
 */
export interface FeedEntry<P extends PlayerResult = PlayerResult> {
  id: string;
  endedAt: number;
  you?: string;
  avatars: Record<string, string>;
  /** Seat id to public id, for the seats an account owns. */
  accounts: Record<string, string>;
  result: MatchResult<P>;
}
export type SubmitOutcome = {
  status: "pending" | "confirmed";
  attestations: number;
  needed: number;
  linked: boolean;
};
/**
 * What an account may see of a match: every player's stats, which seat was its own and the public id of every seat an
 * account owns; never another player's account itself.
 */
export interface HistoryEntry<P extends PlayerResult = PlayerResult> {
  rating?: RatingPoint;
  id: string;
  endedAt: number;
  roomCode: string;
  you?: string;
  attestations: number;
  avatars: Record<string, string>;
  accounts: Record<string, string>;
  result: MatchResult<P>;
}

/**
 * Solo play has no room, so no incarnation; the account stands in for one. The legacy game keeps the form it always
 * had, so its record ids and rating scopes do not move; any other game's solo rounds are kept apart by its id.
 */
const soloIncarnation = (gameId: string, uid: string): string =>
  gameId === LEGACY_GAME_ID ? `solo:${uid}` : `solo:${gameId}:${uid}`;

/** Every game's history, over one database and one room store. */
export class HistoryStore {
  private views = new Map<string, GameHistory>();
  constructor(
    readonly platform: Platform,
    private database: HistoryDatabase,
    private rooms: RoomStore,
    private now: () => number,
  ) {}
  async allowActivity(address: string): Promise<boolean> {
    return this.rooms.database.allowance(
      digest(`activity:${rateLimitAddress(address)}`),
      this.now(),
      READS_PER_HOUR,
    );
  }
  /**
   * One game's history, by id or by the registration itself (which types the view). An unregistered game is refused
   * with 404.
   */
  game<
    P extends PlayerResult = PlayerResult,
    T extends object = object,
    C = unknown,
  >(registration: string | GameRegistration<P, T, C>): GameHistory<P, T> {
    const game = this.platform.game(
      typeof registration === "string" ? registration : registration.id,
    );
    if (typeof registration !== "string" && registration !== game)
      throw new RangeError(`${game.id} is registered differently`);
    let view = this.views.get(game.id);
    if (!view) {
      view = new GameHistory(
        game,
        this.platform,
        this.database,
        this.rooms,
        this.now,
      );
      this.views.set(game.id, view);
    }
    return view as GameHistory<P, T>;
  }
}

/** One game's history; `P` and `T` are its registration's player and totals, for callers that know them. */
export class GameHistory<
  P extends PlayerResult = PlayerResult,
  T extends object = object,
> {
  constructor(
    readonly game: AnyGame,
    private platform: Platform,
    private database: HistoryDatabase,
    private rooms: RoomStore,
    private now: () => number,
  ) {}

  /**
   * A rate-limit key for this game. Budgets are per game, so one game's play cannot spend another's; the legacy
   * game keeps its keys exactly as they were. Keys for one room and rider need no scope (a room serves one game) and
   * the rename budget is the shared account's; a per-address budget is scoped like any other.
   */
  private limit(key: string): string {
    return digest(
      this.game.id === LEGACY_GAME_ID ? key : `${this.game.id}:${key}`,
    );
  }

  /** Runtime boundary for a result of this game. */
  parseResult(raw: unknown): MatchResult<P> | undefined {
    return parseMatchResult(this.game, this.platform.account, raw) as
      MatchResult<P> | undefined;
  }

  /**
   * Who is reporting, decided from the room token alone and before anything costly: the HTTP layer reads the body and
   * verifies a sign-in only for a caller this has accepted. Room tokens are free to mint, so the address is limited too.
   * A room of another game is refused like a room that is not there.
   */
  async admit(
    code: string,
    token: string,
    address: string,
    roundReport = false,
  ): Promise<Reporter> {
    if (!validCode(code) || !validToken(token))
      throw new RoomError(401, "Invalid identity");
    const room = await this.rooms.get(code),
      rider = peerId(token),
      member = room.members[rider];
    if (roomGameId(room) !== this.game.id)
      throw new RoomError(404, "Room is for another game");
    if (!member || member.expiresAt <= this.now())
      throw new RoomError(403, "Join the room first");
    // Only the party service accepts results for these rooms. Refuse both match and round reports.
    if (isPartyRoom(room))
      throw new RoomError(
        403,
        "Party games do not count toward history or ratings",
      );
    const allowed =
      (await this.rooms.database.allowance(
        digest(`${roundReport ? "round-results" : "results"}:${code}:${rider}`),
        this.now(),
        roundReport ? 600 : SUBMISSIONS_PER_HOUR,
      )) &&
      (await this.rooms.database.allowance(
        this.limit(
          `${roundReport ? "round-results" : "results"}-address:${address}`,
        ),
        this.now(),
        roundReport ? 3000 : SUBMISSIONS_PER_ADDRESS_PER_HOUR,
      ));
    if (!allowed) throw new RoomError(429, "Too many results; try later");
    return {
      gameId: this.game.id,
      code,
      rider,
      incarnation: room.incarnation,
      mode: "multiplayer",
    };
  }

  /** Local solo play has no room transport. Reports require an account and never move Elo against bots. */
  async admitSolo(
    uid: string,
    address: string,
    roundReport = true,
  ): Promise<Reporter> {
    const kind = roundReport ? "solo-round" : "solo-results";
    const allowed =
      (await this.rooms.database.allowance(
        this.limit(`${kind}:${uid}`),
        this.now(),
        roundReport ? 600 : SUBMISSIONS_PER_HOUR,
      )) &&
      (await this.rooms.database.allowance(
        this.limit(`${kind}-address:${address}`),
        this.now(),
        roundReport ? 3000 : SUBMISSIONS_PER_ADDRESS_PER_HOUR,
      ));
    if (!allowed) throw new RoomError(429, "Too many solo rounds; try later");
    return {
      gameId: this.game.id,
      code: "SO00",
      rider: SOLO_RATING_PLAYER_ID,
      incarnation: soloIncarnation(this.game.id, uid),
      mode: "solo",
    };
  }

  async submitSolo(
    reporter: Reporter,
    body: unknown,
    uid: string,
    roundReport = true,
  ): Promise<SubmitOutcome> {
    const result = plain(body) ? this.parseResult(body.result) : undefined;
    if (
      !result ||
      (result.round !== undefined) !== roundReport ||
      humansOf(this.game, result).length !== 1 ||
      humansOf(this.game, result)[0] !== SOLO_RATING_PLAYER_ID ||
      result.finishers.length !== 1 ||
      result.finishers[0] !== SOLO_RATING_PLAYER_ID ||
      reporter.incarnation !== soloIncarnation(this.game.id, uid)
    )
      throw new RoomError(
        400,
        "Solo reports must contain one signed-in human and the correct result kind",
      );
    return this.submit(reporter, body, uid, true);
  }

  /** One player's report. `uid` is that player's own verified account, or undefined for a guest; nothing in the body can name one. */
  async submit(
    reporter: Reporter,
    body: unknown,
    uid: string | undefined,
    requireAccount = false,
  ): Promise<SubmitOutcome> {
    const { code, rider } = reporter,
      game = this.game;
    const { result, avatarId, solo, needed } = reportResult(reporter, body, {
      game,
      rider,
      platform: this.platform,
      parse: (raw) => this.parseResult(raw),
    });
    // Only an account makes a record permanent, and fresh room tokens are free, so the per-rider limit above cannot
    // bound permanent storage. This one can: past it a report still counts, as a guest's, and the record expires.
    const account =
      uid !== undefined &&
      (await this.rooms.database.allowance(
        this.limit(
          `${result.round === undefined ? "link" : "round-link"}:${uid}`,
        ),
        this.now(),
        result.round === undefined ? LINKS_PER_HOUR : 600,
      ))
        ? uid
        : undefined;
    if (
      (result.round !== undefined || requireAccount) &&
      uid !== undefined &&
      account === undefined
    )
      throw new RoomError(
        429,
        result.round !== undefined
          ? "Too many rated rounds; try later"
          : "Too many account results; try later",
      );
    const id = matchRecordId(reporter.incarnation, result),
      player = result.players.find((entry) => entry.playerId === rider)!;
    const submission = {
      game,
      code,
      rider,
      id,
      reporter,
      result,
      player,
      account,
      avatarId,
      solo,
      needed,
    };
    return this.database.transactMatch(game.id, id, (current) =>
      recordReport(submission, current, () => this.now()),
    );
  }

  /** The shared account with this game's rating, rank and totals. */
  async profile(uid: string): Promise<Profile<T> | undefined> {
    if (
      !(await this.rooms.database.allowance(
        this.limit(`history:${uid}`),
        this.now(),
        READS_PER_HOUR,
      ))
    )
      throw new RoomError(429, "Too many requests; try later");
    const profile = (await this.database.profile(this.game.id, uid)) as
      Profile<T> | undefined;
    if (profile) delete profile.ratingGuard;
    if (profile?.rating?.games)
      profile.rank = await this.database.rank(
        this.game.id,
        Math.round(profile.rating.value),
      );
    return profile;
  }

  /**
   * The account's username, the same in every game. Usernames are not unique and not reserved: they are what friends
   * call a player, not an identifier. The account is the identifier.
   */
  async rename(uid: string, body: unknown): Promise<{ username: string }> {
    if (
      !plain(body) ||
      Object.keys(body).length !== 1 ||
      !this.platform.account.validName(body.username)
    )
      throw new RoomError(400, this.platform.account.nameRule);
    if (
      !(await this.rooms.database.allowance(
        digest(`rename:${uid}`),
        this.now(),
        RENAMES_PER_HOUR,
      ))
    )
      throw new RoomError(429, "Too many changes; try later");
    await this.database.setUsername(uid, body.username, this.now());
    return { username: body.username };
  }

  /**
   * Everyone's recent games in this game. Public like the leaderboard, so limited by address; a signed-in caller also
   * learns which seat was theirs. `before` pages backwards from a listed `endedAt`.
   */
  async feed(
    address: string,
    uid: string | undefined,
    before: number | FeedCursor | undefined,
  ): Promise<{ matches: FeedEntry<P>[]; nextBefore: string | null }> {
    if (
      !(await this.rooms.database.allowance(
        this.limit(`feed:${address}`),
        this.now(),
        READS_PER_HOUR,
      ))
    )
      throw new RoomError(429, "Too many requests; try later");
    const matches: FeedEntry<P>[] = [];
    let cursor = typeof before === "number" ? { at: before } : before;
    // Bound work per request, but return the scan cursor even if all scanned rows
    // were hidden, so the caller can continue to older corroborated matches.
    for (let batch = 0; batch < 10; batch++) {
      const records = await this.database.recentMatches(
        this.game.id,
        cursor,
        HISTORY_PAGE,
      );
      for (const row of records) {
        cursor = row.cursor;
        const entry = feedEntry<P>(row.match, uid);
        if (!entry) continue;
        matches.push(entry);
        if (matches.length === HISTORY_PAGE)
          return { matches, nextBefore: formatFeedCursor(cursor) };
      }
      if (records.length < HISTORY_PAGE || cursor === undefined)
        return { matches, nextBefore: null };
    }
    return { matches, nextBefore: cursor ? formatFeedCursor(cursor) : null };
  }

  async leaderboard(
    address: string,
    uid?: string,
  ): Promise<LeaderboardEntry[]> {
    if (
      !(await this.rooms.database.allowance(
        this.limit(`leaderboard:${address}`),
        this.now(),
        READS_PER_HOUR,
      ))
    )
      throw new RoomError(429, "Too many requests; try later");
    return this.database.leaderboard(this.game.id, uid);
  }

  async history(
    uid: string,
    before: number | undefined,
  ): Promise<{
    profile: Profile<T> | undefined;
    matches: HistoryEntry<P>[];
    rivals: Rivalries;
  }> {
    if (
      !(await this.rooms.database.allowance(
        this.limit(`history:${uid}`),
        this.now(),
        READS_PER_HOUR,
      ))
    )
      throw new RoomError(429, "Too many requests; try later");
    const [profile, records, rivals] = await Promise.all([
      this.profile(uid),
      this.database.matchesFor(this.game.id, uid, before, HISTORY_PAGE),
      this.database.rivals(this.game.id, uid),
    ]);
    return {
      profile,
      rivals,
      matches: records.map((record) => historyEntry<P>(record, uid)),
    };
  }
}
