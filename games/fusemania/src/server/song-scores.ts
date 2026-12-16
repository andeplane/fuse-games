import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { RoomError } from "fuse-network-be";
import { publicIdOf, type HistoryDatabase } from "fuse-platform";
import {
  record,
  type TelemetryDatabase,
  type TelemetryTransaction,
} from "fuse-telemetry/metrics-database";
import {
  LEAD_IN_MS,
  SOLO_LEAD_IN_MS,
  type Library,
  type SongSource,
} from "../engine/index.js";
import {
  scoreSource,
  type ScoreEntry,
  type SongBoard,
} from "../song-scores.js";
import { verifyRun, type RunChart } from "./ranked-replay.js";

const HOUR = 3_600_000;
const MAX_EVIDENCE_BYTES = 900_000;
const CATALOG_CACHE_MS = 15_000;
interface RankedEntry extends ScoreEntry {
  uid: string;
}
interface Ticket extends RunChart {
  uid: string;
  version: string;
  startedAt: number;
  expiresAt: number;
  status: "started" | "completed";
}
export interface SongScoreOptions {
  database: TelemetryDatabase;
  accounts: Pick<HistoryDatabase, "accounts">;
  library: Library;
  sources: readonly SongSource[];
  rules: string;
  now(): number;
  id(): string;
}
const publicEntry = ({
  uid,
  name,
  rating,
  endedAt,
}: RankedEntry): ScoreEntry => ({
  publicId: publicIdOf(uid),
  name,
  rating,
  endedAt,
});
const integer = (n: unknown): n is number => Number.isSafeInteger(n);
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");

function validTicketTime(
  data: Record<string, unknown>,
): data is Record<string, unknown> & Pick<Ticket, "startedAt" | "expiresAt"> {
  return (
    integer(data.startedAt) &&
    data.startedAt >= 0 &&
    integer(data.expiresAt) &&
    data.expiresAt > data.startedAt
  );
}

function validTicketStatus(
  data: Record<string, unknown>,
): data is Record<string, unknown> & Pick<Ticket, "status"> {
  return (
    data.status === "started" ||
    (data.status === "completed" &&
      integer(data.rating) &&
      data.rating >= 0 &&
      data.rating <= 1_000_000)
  );
}

function validChart(
  data: Record<string, unknown>,
): data is Record<string, unknown> & RunChart {
  return (
    typeof data.song === "string" &&
    integer(data.chart) &&
    data.chart >= 0 &&
    (data.leadIn === SOLO_LEAD_IN_MS || data.leadIn === LEAD_IN_MS)
  );
}

function parseTicket(value: unknown): Ticket {
  const data = record(value);
  if (
    !data ||
    typeof data.uid !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(data.uid) ||
    !validChart(data) ||
    typeof data.version !== "string" ||
    !/^[a-f0-9]{64}$/.test(data.version) ||
    !validTicketTime(data) ||
    !validTicketStatus(data)
  )
    throw new Error("Stored song ticket is invalid");
  return {
    uid: data.uid,
    song: data.song,
    chart: data.chart,
    version: data.version,
    leadIn: data.leadIn,
    startedAt: data.startedAt,
    expiresAt: data.expiresAt,
    status: data.status,
  };
}

function sameRun(checked: Ticket, ticket: Ticket) {
  return (
    checked.uid === ticket.uid &&
    checked.song === ticket.song &&
    checked.chart === ticket.chart &&
    checked.version === ticket.version &&
    checked.leadIn === ticket.leadIn &&
    checked.startedAt === ticket.startedAt &&
    checked.expiresAt === ticket.expiresAt
  );
}

/** Server-owned completion events and leaderboard projections share the existing telemetry database adapter.
 * They never pass through the anonymous analytics ingestion endpoint. */
export class SongScores {
  private versions = new Map<string, string>();
  private catalogGeneration = 0;
  private cachedCatalog: { until: number; songs: SongBoard[] } | undefined;
  private pendingCatalog:
    { generation: number; promise: Promise<SongBoard[]> } | undefined;
  constructor(private options: SongScoreOptions) {
    for (const source of options.sources)
      this.versions.set(
        source.id,
        digest(scoreSource(options.rules, source.ssc, source.id)),
      );
  }
  private chart(song: unknown, chart: unknown) {
    if (typeof song !== "string" || !integer(chart) || chart < 0)
      throw new RoomError(400, "Unknown song or chart");
    const info = this.options.library.song(song),
      version = this.versions.get(song);
    if (!info || !version || !info.charts[chart])
      throw new RoomError(400, "Unknown song or chart");
    return {
      info,
      chart,
      version,
      key: `telemetry-song-boards/${version}_${chart}`,
    };
  }
  async catalog(): Promise<SongBoard[]> {
    const generation = this.catalogGeneration;
    if (this.cachedCatalog && this.cachedCatalog.until > this.options.now())
      return structuredClone(this.cachedCatalog.songs);
    let pending = this.pendingCatalog;
    if (!pending || pending.generation !== generation) {
      const promise = this.readCatalog()
        .then((songs) => {
          if (generation === this.catalogGeneration)
            this.cachedCatalog = {
              until: this.options.now() + CATALOG_CACHE_MS,
              songs,
            };
          return songs;
        })
        .finally(() => {
          if (this.pendingCatalog?.promise === promise)
            this.pendingCatalog = undefined;
        });
      pending = { generation, promise };
      this.pendingCatalog = pending;
    }
    const songs = await pending.promise;
    // A completion invalidates an already in-flight read as well as a settled cache.
    return generation === this.catalogGeneration
      ? structuredClone(songs)
      : this.catalog();
  }
  private invalidateCatalog(): void {
    this.catalogGeneration++;
    this.cachedCatalog = undefined;
  }
  private async readCatalog(): Promise<SongBoard[]> {
    const songs = this.options.library.songs;
    const keys = songs.flatMap((song) =>
      song.charts.map((_, i) => this.chart(song.id, i).key),
    );
    const stored = await this.options.database.readMany(keys);
    let index = 0;
    return songs.map((song) => ({
      song: song.id,
      title: song.title,
      plays: stored
        .slice(index, index + song.charts.length)
        .reduce<number>((sum, board) => sum + this.plays(board), 0),
      charts: song.charts.map((chart, i) => {
        const data = this.entries(stored[index++]);
        return {
          chart: i,
          difficulty: chart.name,
          meter: chart.meter,
          version: this.versions.get(song.id)!,
          ...(data[0] ? { top: publicEntry(data[0]) } : {}),
        };
      }),
    }));
  }
  private plays(value: unknown): number {
    const plays = record(value)?.plays;
    if (plays === undefined) return 0;
    if (!integer(plays) || plays < 0 || plays >= Number.MAX_SAFE_INTEGER)
      throw new Error("Stored song play count is invalid");
    return plays;
  }
  private entries(value: unknown): RankedEntry[] {
    if (value === undefined) return [];
    const data = record(value);
    if (
      !data ||
      !Array.isArray(data.players) ||
      data.players.length > 100 ||
      !data.players.every((raw) => {
        const row = record(raw);
        return (
          row &&
          typeof row.uid === "string" &&
          typeof row.name === "string" &&
          row.name.length <= 100 &&
          integer(row.rating) &&
          row.rating >= 0 &&
          row.rating <= 1_000_000 &&
          integer(row.endedAt)
        );
      })
    )
      throw new Error("Stored song leaderboard is invalid");
    return data.players as RankedEntry[];
  }
  async leaderboard(song: unknown, chart: unknown): Promise<ScoreEntry[]> {
    const { key } = this.chart(song, chart);
    return this.entries((await this.options.database.readMany([key]))[0]).map(
      publicEntry,
    );
  }
  async start(uid: string, raw: unknown) {
    const data = record(raw);
    const selected = this.chart(data?.song, data?.chart);
    if (data?.version !== selected.version)
      throw new RoomError(409, "The chart changed; reload Fusemania");
    if (data.leadIn !== SOLO_LEAD_IN_MS && data.leadIn !== LEAD_IN_MS)
      throw new RoomError(400, "Invalid lead-in");
    const id = this.options.id(),
      now = this.options.now();
    const ticket: Ticket = {
      uid,
      song: selected.info.id,
      chart: selected.chart,
      version: selected.version,
      leadIn: data.leadIn,
      startedAt: now,
      expiresAt: now + HOUR,
      status: "started",
    };
    await this.options.database.transact(async (tx) => {
      const key = `telemetry-song-runs/${id}`;
      const activeKey = `telemetry-song-active/${digest(uid)}`;
      const [old, active] = await tx.getMany([key, activeKey]);
      if (old) throw new Error("Duplicate run id");
      // Starting another song cancels the previous ticket, including across devices/instances.
      tx.set(key, ticket);
      tx.set(activeKey, {
        id,
        expiresAt: ticket.expiresAt,
        previous: record(active)?.id ?? null,
      });
    });
    return { id };
  }

  private updateLeaderboard(
    tx: TelemetryTransaction,
    entry: RankedEntry,
    personal: unknown,
    board: unknown,
    keys: { personal: string; board: string },
  ) {
    const { uid, rating: result } = entry;
    const previous =
      personal === undefined
        ? undefined
        : this.entries({ players: [personal] })[0];
    if (previous && previous.uid !== uid)
      throw new Error("Stored personal best has the wrong owner");
    let players = this.entries(board);
    if (!previous || Number(previous.rating) < result) {
      players = players.filter((row) => row.uid !== uid);
      players.push(entry);
      players.sort(
        (a, b) =>
          b.rating - a.rating ||
          a.endedAt - b.endedAt ||
          a.uid.localeCompare(b.uid),
      );
      tx.set(keys.personal, entry);
    }
    tx.set(keys.board, {
      players: players.slice(0, 100),
      plays: this.plays(board) + 1,
    });
  }

  async complete(uid: string, id: string, raw: unknown) {
    if (!/^[a-f0-9]{32}$/.test(id)) throw new RoomError(400, "Invalid run");
    const key = `telemetry-song-runs/${id}`;
    const initial = record((await this.options.database.readMany([key]))[0]);
    if (!initial || initial.uid !== uid)
      throw new RoomError(404, "Run not found");
    const ticket = parseTicket(initial);
    const selected = this.chart(ticket.song, ticket.chart);
    if (ticket.version !== selected.version)
      throw new RoomError(409, "The chart changed; replay the song");
    // A completed event is immutable: retries return the original result, never re-run caller-supplied evidence.
    if (ticket.status === "completed") {
      this.invalidateCatalog();
      return { rating: initial.rating, saved: true };
    }
    const now = this.options.now();
    if (ticket.expiresAt <= now)
      throw new RoomError(410, "Run expired; replay the song");
    // Ticket may arrive during the lead-in, so require at least the actual song duration server-side.
    if (now - ticket.startedAt < selected.info.endMs)
      throw new RoomError(409, "The song has not finished yet");
    const { inputs, result } = verifyRun(
      this.options.library,
      ticket,
      selected.info.endMs,
      raw,
    );
    const account = (await this.options.accounts.accounts([uid])).get(uid);
    const name = account?.username ?? account?.name;
    if (!name)
      throw new RoomError(
        409,
        "Choose your account name before saving a highscore",
      );
    const entry: RankedEntry = { uid, name, rating: result, endedAt: now };
    // Canonicalize after validation and replay. The API never accepts client-compressed evidence.
    // A bytes field avoids Firestore's per-map overhead; the cap leaves >140KiB for bounded metadata.
    const inputEvidence = deflateSync(
      Buffer.from(JSON.stringify(inputs), "utf8"),
    );
    if (inputEvidence.byteLength > MAX_EVIDENCE_BYTES)
      throw new RoomError(400, "Input evidence too large");
    const outcome = await this.options.database.transact(async (tx) => {
      const personalKey = `telemetry-song-bests/${digest(`${uid}:${selected.key}`)}`;
      const activeKey = `telemetry-song-active/${digest(uid)}`;
      const [stored, board, personal, active] = await tx.getMany([
        key,
        selected.key,
        personalKey,
        activeKey,
      ]);
      const current = record(stored);
      const checked = parseTicket(current);
      if (current?.status === "completed")
        return { rating: current.rating, saved: true };
      if (record(active)?.id !== id)
        throw new RoomError(409, "A newer song replaced this run");
      if (!sameRun(checked, ticket) || ticket.expiresAt <= this.options.now())
        throw new RoomError(410, "Run expired");
      this.updateLeaderboard(tx, entry, personal, board, {
        personal: personalKey,
        board: selected.key,
      });
      tx.set(key, {
        ...ticket,
        status: "completed",
        name: "fuse.Song Completed",
        gameId: "fusemania",
        difficulty: selected.info.charts[ticket.chart]!.name,
        rating: result,
        percent: result / 10_000,
        endedAt: now,
        inputEvidence,
        inputEncoding: "json+deflate",
        inputCount: inputs.length,
        expiresAt: now + 90 * 24 * HOUR,
      });
      return { rating: result, saved: true };
    });
    this.invalidateCatalog();
    return outcome;
  }
}
