import { createHash } from "node:crypto";
import { RoomError } from "fuse-network-be";
import type { AnyGame, PlayerResult, Platform } from "./game.js";
import {
  attestationsNeeded,
  humansOf,
  plain,
  type MatchResult,
  type MatchRecord,
} from "./result.js";
import type { Credit, HistoryMutation } from "./settlement.js";
import type { Reporter, SubmitOutcome } from "./history.js";

export const PENDING_TTL_MS = 24 * 3_600_000;
export const GUEST_MATCH_TTL_MS = 30 * 24 * 3_600_000;
export function reportResult(
  reporter: Reporter,
  body: unknown,
  {
    game,
    rider,
    platform,
    parse,
  }: {
    game: AnyGame;
    rider: string;
    platform: Platform;
    parse: (raw: unknown) => MatchResult | undefined;
  },
) {
  if (reporter.gameId !== game.id)
    throw new RoomError(400, "Report for another game");
  if (
    !plain(body) ||
    !Object.keys(body).every((key) => key === "result" || key === "avatarId") ||
    (body.avatarId !== undefined &&
      !platform.account.validAvatar(body.avatarId))
  )
    throw new RoomError(400, "Invalid match result");
  const result = parse(body.result),
    avatarId = body.avatarId as string | undefined;
  if (!result) throw new RoomError(400, "Invalid match result");
  const humans = humansOf(game, result);
  // A one-human result is self-reported personal progress, not proof that a
  // room had no other players. Only corroborated results enter the feed.
  const solo = humans.length === 1;
  const needed =
    result.round === undefined
      ? solo
        ? 1
        : Math.max(2, attestationsNeeded(result))
      : attestationsNeeded(result);
  if (!humans.includes(rider))
    throw new RoomError(403, "Only a rider in the match can report it");
  return { result, avatarId, solo, needed };
}

/** Information checked once, before the storage transaction and any of its retries. */
interface Submission {
  game: AnyGame;
  reporter: Reporter;
  code: string;
  rider: string;
  id: string;
  result: MatchResult;
  player: PlayerResult;
  solo: boolean;
  needed: number;
  account: string | undefined;
  avatarId: string | undefined;
}

function pendingMatch(submission: Submission, now: number): MatchRecord {
  const { game, reporter, result, id, code } = submission;
  return {
    gameId: game.id,
    ...(reporter.mode === undefined ? {} : { playMode: reporter.mode }),
    groupScope: createHash("sha256")
      .update(JSON.stringify([game.id, reporter.incarnation, result.matchId]))
      .digest("hex")
      .slice(0, 40),
    version: 1,
    ratingScope: createHash("sha256")
      .update(
        JSON.stringify([
          reporter.incarnation,
          result.matchId,
          result.round ?? "game",
        ]),
      )
      .digest("hex")
      .slice(0, 40),
    id,
    roomCode: code,
    status: "pending",
    result,
    attesters: [],
    uidByPlayer: {},
    avatars: {},
    participantUids: [],
    createdAt: now,
    expiresAt: now + PENDING_TTL_MS,
  };
}
function attest(submission: Submission, match: MatchRecord) {
  const { result, rider, solo, avatarId, account } = submission;
  if (!match.attesters.includes(rider)) match.attesters.push(rider);
  // Older records could be confirmed by one seat. Do not let a repeat report
  // create new credits or publish one until another seat has corroborated it.
  if (
    result.round === undefined &&
    !solo &&
    match.status === "confirmed" &&
    match.attesters.length < 2
  )
    throw new RoomError(409, "Match needs another player's report");
  if (avatarId !== undefined) match.avatars[rider] = avatarId;
  // One account per seat and one seat per account: a second device on the same account reports, but is not credited twice.
  const linking =
    account !== undefined &&
    match.uidByPlayer[rider] === undefined &&
    !Object.values(match.uidByPlayer).includes(account);
  if (linking) match.uidByPlayer[rider] = account;
  return linking ? account : undefined;
}
function creditsFor(
  submission: Submission,
  match: MatchRecord,
  linked: string | undefined,
  now: number,
): Credit[] {
  const { game, result, solo, rider, player } = submission;
  const credits: Credit[] = [];
  function creditFor(
    owner: string,
    seat: PlayerResult,
    avatar: string | undefined,
    at: number,
  ): Credit {
    return {
      uid: owner,
      name: seat.name,
      ...(avatar === undefined ? {} : { avatarId: avatar }),
      at,
      stats: game.credit(seat, match.result.players),
    };
  }
  if (
    match.status === "pending" &&
    match.attesters.filter((id) => result.finishers.includes(id)).length >=
      attestationsNeeded(result) &&
    (result.round !== undefined || solo || match.attesters.length >= 2)
  ) {
    match.status = "confirmed";
    match.endedAt = now;
    for (const [seat, owner] of Object.entries(match.uidByPlayer))
      credits.push(
        creditFor(
          owner,
          match.result.players.find((entry) => entry.playerId === seat)!,
          match.avatars[seat],
          now,
        ),
      );
  } else if (match.status === "confirmed" && linked !== undefined)
    credits.push(
      creditFor(linked, player, match.avatars[rider], match.endedAt ?? now),
    );
  if (result.round !== undefined) credits.length = 0;
  return credits;
}
function setRetention(match: MatchRecord, submission: Submission, now: number) {
  const { result, solo } = submission;
  if (match.status === "confirmed") {
    match.participantUids = [...new Set(Object.values(match.uidByPlayer))];
    const hasAccounts = match.participantUids.length > 0;
    // Round receipts remain durable and idempotent, but do not appear as career games or in the public feed.
    if (result.round !== undefined) match.participantUids = [];
    else if (!solo) match.feedAt ??= match.endedAt;
    if (hasAccounts) delete match.expiresAt;
    else match.expiresAt = (match.endedAt ?? now) + GUEST_MATCH_TTL_MS;
  }
}
/** Complete one retry using only the supplied current record and a fresh timestamp. */
export function recordReport(
  submission: Submission,
  current: MatchRecord | undefined,
  clock: () => number,
): HistoryMutation<SubmitOutcome> {
  const { game, rider, account, needed } = submission;
  // Record ids hash a room incarnation, and a room serves one game; this only fails on a forged or corrupt record.
  if (current && current.gameId !== game.id)
    throw new RoomError(409, "Match belongs to another game");
  const now = clock();
  const match = current
    ? structuredClone(current)
    : pendingMatch(submission, now);
  const linked = attest(submission, match);
  const credits = creditsFor(submission, match, linked, now);
  setRetention(match, submission, now);
  return {
    match,
    credits,
    result: {
      status: match.status,
      attestations: match.attesters.length,
      needed,
      linked: account !== undefined && match.uidByPlayer[rider] === account,
    },
  };
}
