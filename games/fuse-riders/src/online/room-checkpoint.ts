import { memberId, uint32 } from "fuse-netcode";
import {
  MAX_SPECTATORS,
  readyPhase,
  type Fold,
  type RoomState,
  type Spectator,
} from "../engine/apply-tick.js";
import { BOT_ID_PREFIX } from "../engine/bot-controller.js";
import {
  decodeGameState,
  encodeGameState,
} from "../engine/codec/checkpoint.js";
import { loggedRiderName } from "../engine/rider-name.js";
import { parseRoomSettings } from "../engine/room-settings.js";
import { stepsCover } from "../engine/tick-driver.js";
import type { PlayerState } from "../engine/state.js";
import { isRiderAvatarId } from "../engine/avatar-id.js";
export function encodeRoom(state: RoomState) {
  return [
    encodeGameState(state.game),
    state.settings,
    [...state.folds].map(([id, fold]) => [
      id,
      fold.generation,
      fold.flags,
      fold.activeGesture,
      fold.latestGesture,
      ...(fold.ready || fold.away ? [fold.ready === true] : []),
      ...(fold.away ? [1] : []),
    ]),
    [...state.bots],
    [...state.spectators].map(([id, watcher]) => [
      id,
      watcher.name,
      watcher.connected,
      watcher.generation,
      ...(watcher.away ? [1] : []),
    ]),
  ];
}

function decodeBots(game: RoomState["game"], rawBots: unknown[]) {
  const bots = new Set<string>();
  for (const id of rawBots) {
    if (
      typeof id !== "string" ||
      !id.startsWith(BOT_ID_PREFIX) ||
      !game.players.has(id) ||
      bots.has(id)
    )
      return;
    bots.add(id);
  }
  // Heads are unique among the humans in the room, and none of them is the AI's (`repairedAvatar`, `isRiderAvatarId`):
  // both are rules a restored room must satisfy too. The AI riders are exempt and all wear `robot`, so they are counted
  // out here rather than checked — `decodeRoom` is the one place that knows which seats are theirs. A world where a
  // person wears the robot cannot be reached by rules 51's own fold, and a peer on rules 50 is never heard at all, so
  // this refuses nothing that can arrive today; it is here because a boundary that knows the rule should apply it, not
  // trust that nothing upstream will ever hand it one. Colours are checked in `gameInvariants`.
  const heads = new Set<string>();
  for (const player of game.players.values()) {
    if (bots.has(player.id)) continue;
    if (!isRiderAvatarId(player.avatarId)) return;
    if (heads.has(player.avatarId)) return;
    heads.add(player.avatarId);
  }
  return bots;
}

function decodeGesture({
  generation,
  flags,
  active,
  latest,
}: {
  generation: unknown;
  flags: unknown;
  active: unknown;
  latest: unknown;
}) {
  if (
    !uint32(generation) ||
    !uint32(flags) ||
    flags > 3 ||
    !uint32(active) ||
    !uint32(latest) ||
    (active !== 0 && active !== latest)
  )
    return;
  return { generation, flags, activeGesture: active, latestGesture: latest };
}

function validVote(
  { size, ready, away }: { size: number; ready: unknown; away: unknown },
  game: RoomState["game"],
  player: PlayerState,
) {
  // A sixth field is the ready vote; a seventh the away mark (`Fold.away`), written only when set, after a `false`
  // vote if there is none, and only for a rider the game has present.
  if (size === 7) {
    // Going away clears the vote. The seat must still be present.
    return away === 1 && ready === false && player.connected === true;
  }
  if (size === 6 && ready !== true) return false;
  return ready !== true || (!!player.connected && readyPhase(game));
}

function decodeFold(game: RoomState["game"], raw: unknown) {
  if (!Array.isArray(raw) || raw.length < 5 || raw.length > 7) return;
  const [id, generation, flags, active, latest, ready, away] = raw;
  if (!memberId(id)) return;
  const player = game.players.get(id);
  if (!player || !validVote({ size: raw.length, ready, away }, game, player))
    return;
  const gesture = decodeGesture({ generation, flags, active, latest });
  if (!gesture) return;
  const fold: Fold = {
    ...gesture,
    ...(ready === true ? { ready: true as const } : {}),
    ...(away === 1 ? { away: true as const } : {}),
  };
  return { id, fold };
}
function decodeFolds(
  game: RoomState["game"],
  rawFolds: unknown[],
  bots: Set<string>,
) {
  const folds = new Map<string, Fold>();
  for (const raw of rawFolds) {
    const row = decodeFold(game, raw);
    if (!row || bots.has(row.id) || folds.has(row.id)) return;
    folds.set(row.id, row.fold);
  }
  for (const player of game.players.values())
    if (!bots.has(player.id) && !folds.has(player.id)) return;
  return folds;
}

function decodeSpectator(raw: unknown) {
  // A fifth field is the away mark, as for a rider's fold, and only on a watcher listed present.
  if (!Array.isArray(raw) || (raw.length !== 4 && raw.length !== 5)) return;
  const [id, watcherName, connected, generation, away] = raw;
  if (
    !memberId(id) ||
    !loggedRiderName(watcherName) ||
    watcherName.trim() !== watcherName ||
    typeof connected !== "boolean" ||
    !uint32(generation) ||
    (raw.length === 5 && (away !== 1 || !connected))
  )
    return;
  const watcher: Spectator = {
    name: watcherName,
    connected,
    generation,
    ...(away === 1 ? { away: true as const } : {}),
  };
  return { id, watcher };
}
function decodeSpectators(game: RoomState["game"], rawSpectators: unknown[]) {
  const spectators = new Map<string, Spectator>();
  for (const raw of rawSpectators) {
    const row = decodeSpectator(raw);
    // A member is a rider or a watcher, never both, and the fold never lists one twice.
    if (!row || spectators.has(row.id) || game.players.has(row.id)) return;
    spectators.set(row.id, row.watcher);
  }
  return spectators;
}

/**
 * The snapshot's game fields, `[game, settings, folds, bots]` before the streams and `[spectators]` after the hash, each
 * checked against the game it describes.
 */
export function decodeRoom(
  fields: readonly unknown[],
  tick: number,
): RoomState | undefined {
  if (fields.length !== 5) return;
  const [gameJson, rawSettings, rawFolds, rawBots, rawSpectators] = fields;
  const game = decodeGameState(gameJson),
    settings = parseRoomSettings(rawSettings);
  if (
    !game ||
    !settings ||
    !stepsCover(tick, game.tick) ||
    !Array.isArray(rawFolds) ||
    !Array.isArray(rawBots) ||
    !Array.isArray(rawSpectators) ||
    rawSpectators.length > MAX_SPECTATORS
  )
    return;
  const bots = decodeBots(game, rawBots);
  if (!bots) return;
  const folds = decodeFolds(game, rawFolds, bots);
  if (!folds) return;
  const spectators = decodeSpectators(game, rawSpectators);
  if (!spectators) return;
  return { tick, game, settings, folds, bots, spectators };
}
