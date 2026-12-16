import { RoomRuntime, type Callbacks, type RuntimeOptions } from "fuse-netcode";
import {
  CONTROLS,
  PURCHASE,
  seriesComplete,
  fuseDriversGame,
  packControls,
  type FuseDriversEntry,
  type FuseDriversEvent,
  type FuseDriversRoom,
  type FuseDriversSettings,
  type FuseDriversView,
} from "../game/index.js";
import { NEUTRAL_INPUT, type TruckInput } from "../game/sim/input.js";
import {
  buyOffroadUpgrade,
  type OffroadPurchase,
} from "../game/offroad/campaign.js";

type GarageQuote = Pick<
  FuseDriversView,
  "matchId" | "round" | "finishTick" | "garage"
>;
/** Keep purchases bound to the exact wallet, item level and round the player saw. */
function quotedUpgrade(
  room: FuseDriversRoom,
  quote: GarageQuote,
  purchase: { id: string; item: OffroadPurchase },
) {
  const { id, item } = purchase;
  const driver = quote.garage[id];
  const current = room.garage[id];
  if (
    !driver ||
    !current ||
    driver.cash !== current.cash ||
    driver.credits !== current.credits ||
    driver[item] !== current[item] ||
    !buyOffroadUpgrade(driver, item) ||
    quote.matchId !== room.matchId ||
    quote.round !== room.round ||
    quote.finishTick !== room.finishTick
  )
    return undefined;
  return driver;
}
export type FuseDriversCallbacks = Callbacks<
  FuseDriversView,
  FuseDriversEvent,
  FuseDriversSettings
>;

/**
 * The driving room: the netcode's runtime with a truck's controls.
 *
 * A driver holds the same keys for seconds at a time, so this logs only a change. Silence in the log means
 * "still as before", which is what the fold assumes, and a race costs a handful of entries per corner
 * rather than one per tick.
 */
export class FuseDriversRuntime extends RoomRuntime<
  FuseDriversRoom,
  FuseDriversEntry,
  FuseDriversView,
  FuseDriversEvent,
  FuseDriversSettings
> {
  /** The bitmask this device last logged; -1 before it has logged any, so the first press always sends. */
  private held = -1;
  private heldScope = "";
  /** What this device's driver holds right now, logged or not: the screen leads its own truck with it. */
  private live = 0;

  constructor(
    code: string,
    settings: FuseDriversSettings,
    callbacks: FuseDriversCallbacks,
    options: RuntimeOptions = {},
  ) {
    super(fuseDriversGame, code, settings, callbacks, options);
  }

  /** Logs the controls when they differ from the ones last logged. */
  drive(input: TruckInput): void {
    this.live = packControls(input);
    const room = this.world?.state;
    const seat = this.player();
    if (
      !room ||
      room.stage !== "running" ||
      !seat?.connected ||
      seat.watcher ||
      seat.generation !== this.generation
    ) {
      this.resetControls();
      return;
    }
    const scope = `${room.matchId}:${room.round}:${this.generation}`;
    const bits = packControls(input);
    if (bits === this.held && scope === this.heldScope) return;
    this.held = bits;
    this.heldScope = scope;
    this.append(CONTROLS, room.matchId, room.round, bits);
    this.sendPackets(this.deps.now());
  }

  protected override resetControls(): void {
    this.held = -1;
    this.heldScope = "";
  }

  /** A hidden page or a closing room must not leave a truck holding a turn for everyone else to watch. */
  protected override releaseControls(): void {
    if (this.held > 0) {
      this.drive(NEUTRAL_INPUT);
    }
  }

  protected override absentControls(): void {
    if (this.held !== -1) this.resetControls();
  }

  get heldNow(): number {
    return this.live;
  }

  /** Quote the rendered wallet and item. Every replica checks that quote when the purchase reaches its log tick. */
  buyUpgrade(item: OffroadPurchase, displayed?: GarageQuote): boolean {
    const room = this.world?.state;
    const seat = this.player();
    if (
      !room ||
      (room.stage !== "over" && room.stage !== "lobby") ||
      seriesComplete(room) ||
      !seat?.connected ||
      seat.watcher ||
      seat.bot ||
      seat.generation !== this.generation
    )
      return false;
    const quote = displayed ?? room;
    const driver = quotedUpgrade(room, quote, { id: seat.id, item });
    if (!driver) return false;
    this.append(
      PURCHASE,
      quote.matchId,
      quote.round,
      quote.finishTick,
      item,
      driver.cash,
      driver.credits,
      driver[item],
    );
    this.sendPackets(this.deps.now());
    return true;
  }

  /** The newest simulated room, for the receipts a device reports; the screen renders from the view. */
  roomState(): FuseDriversRoom | undefined {
    return this.world?.state;
  }

  /** This device's member id, once the room service admitted it ("solo" alone). */
  get self(): string {
    return this.id;
  }
}
