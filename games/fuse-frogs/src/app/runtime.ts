import { RoomRuntime, type Callbacks, type RuntimeOptions } from "fuse-netcode";
import {
  TAP,
  TICK_MS,
  applyTap,
  fuseFrogsGame,
  type FuseFrogsEntry,
  type FuseFrogsEvent,
  type FuseFrogsRoom,
  type FuseFrogsSettings,
  type FuseFrogsView,
  type Run,
} from "../game/index.js";

export type FuseFrogsCallbacks = Callbacks<
  FuseFrogsView,
  FuseFrogsEvent,
  FuseFrogsSettings
>;

/** A tap this device logged that the room may not have folded yet. */
interface Logged {
  tick: number;
  matchId: string;
  board: number;
  frog: number;
  atMs: number;
}

/** The most unfolded taps a device keeps for its prediction; far more than fingers reach in a few ticks. */
const MAX_LOGGED = 64;

/**
 * The Fuse Frogs room: the netcode's runtime plus this device's taps. A tap is logged the moment it lands, stamped with
 * the game ms of the same clock that picks its log tick, and names the board the player saw; the fold applies it at
 * that moment whenever it folds it. Until then `ownRun` applies this device's unfolded taps to its own run with the
 * same pure `applyTap`, so a flip and the next board show at once and the fold changes nothing they showed.
 */
export class FuseFrogsRuntime extends RoomRuntime<
  FuseFrogsRoom,
  FuseFrogsEntry,
  FuseFrogsView,
  FuseFrogsEvent,
  FuseFrogsSettings
> {
  private logged: Logged[] = [];
  /** The world `logged` was written against: a new world (a snapshot, a resync) starts with none. */
  private loggedWorld: unknown;
  /** The newest `atMs` logged, so stamps never go backwards. */
  private lastAtMs = 0;
  constructor(
    code: string,
    settings: FuseFrogsSettings,
    callbacks: FuseFrogsCallbacks,
    options: RuntimeOptions = {},
  ) {
    super(fuseFrogsGame, code, settings, callbacks, options);
  }
  /** The stamping clock in game ms: what a tap logged now is stamped with, and what the HUD's clock reads. */
  gameMs(): number {
    return this.clock.tick() * TICK_MS;
  }
  /** Drops what no longer predicts anything: taps of another world or match, and taps the room has folded. */
  private prune(room: FuseFrogsRoom): void {
    if (this.loggedWorld !== this.world) {
      this.loggedWorld = this.world;
      this.logged = [];
      this.lastAtMs = 0;
    }
    this.logged = this.logged.filter(
      (entry) => entry.tick > room.tick && entry.matchId === room.matchId,
    );
  }
  /**
   * Logs a tap on frog `frog` of board `board` (the board on screen, from `ownRun`). False when this device has no
   * run to tap in right now; the fold has the last word on whether a logged tap applies.
   */
  tap(board: number, frog: number): boolean {
    const room = this.world?.state;
    if (
      !room ||
      room.stage !== "running" ||
      this.hiddenState ||
      !this.player()?.connected ||
      !room.runs[this.id] ||
      !Number.isInteger(board) ||
      board < 0 ||
      !Number.isInteger(frog) ||
      frog < 0 ||
      frog >= 16
    )
      return false;
    this.prune(room);
    const tick = this.recorder.next(),
      atMs = Math.max(
        (tick - 1) * TICK_MS,
        Math.min(
          tick * TICK_MS - 1,
          Math.max(this.lastAtMs, Math.floor(this.gameMs())),
        ),
      );
    this.lastAtMs = atMs;
    this.recorder.at(tick, [TAP, board, frog, atMs]);
    if (this.logged.length >= MAX_LOGGED) this.logged.shift();
    this.logged.push({ tick, matchId: room.matchId, board, frog, atMs });
    this.sendPackets(this.deps.now());
    return true;
  }
  /**
   * This device's own run in `view` with its unfolded taps applied: the run to draw and to name boards from. Undefined
   * when the view seats no player for this device.
   */
  ownRun(view: FuseFrogsView): Run | undefined {
    const me = view.players.find((player) => player.id === this.id);
    if (!me) return;
    const {
      board,
      count,
      bits,
      shape,
      layoutSeed,
      deadlineMs,
      swarms,
      taps,
      lastClearMs,
      lastBonusMs,
      done,
    } = me;
    let run: Run = {
      board,
      count,
      bits,
      shape,
      layoutSeed,
      deadlineMs,
      swarms,
      taps,
      lastClearMs,
      lastBonusMs,
      done,
    };
    const room = this.world?.state;
    if (room) this.prune(room);
    if (view.phase !== "running" || !me.playing) return run;
    for (const entry of this.logged)
      if (
        entry.tick > view.tick &&
        entry.matchId === view.matchId &&
        entry.atMs >= view.startMs
      )
        run = applyTap(run, entry, view.seed).run;
    return run;
  }
  /** The newest simulated room, for the reports a device sends; the screen renders from the view. */
  roomState(): FuseFrogsRoom | undefined {
    return this.world?.state;
  }
  /** This device's member id, once the room service admitted it ("solo" alone). */
  get self(): string {
    return this.id;
  }
  /** The log was reset (a resync): what was logged is gone. */
  protected resetControls(): void {
    this.logged = [];
    this.lastAtMs = 0;
  }
  protected absentControls(): void {
    this.logged = [];
  }
}
