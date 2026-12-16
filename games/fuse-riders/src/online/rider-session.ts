import type { RiderApp } from "./rider-app.js";
import { createRoomMetrics } from "./room-metrics.js";
import { partySettings } from "./party.js";
import { RiderReconciler } from "../render/time/reconcile.js";
import {
  loadRoomSettings,
  type RoomSettings,
} from "../engine/room-settings.js";
import type { WorldView } from "../engine/view.js";
import { Telemetry, telemetryEndpoint } from "./telemetry.js";
import { startAnalytics, track } from "./analytics.js";
import { createFunnel } from "./funnel.js";
import { storage, openingName } from "./rider-services.js";

export class RiderSession {
  id;
  isHost;
  // Who runs the room as the fold sees it, and whether that is this device. The creator holds it while it is here;
  // the delegate holds it while the creator is away, and hands it straight back (ADR 047 §9).
  managerId;
  manages;
  joined;
  // This device has a place in the room's watching list: in the room, with no seat and no controls.
  watching;
  settings;
  snapshot: WorldView | undefined;
  /**
   * This device takes its own seat the moment the room's first frame arrives, rather than filling in a form first.
   * An invited one has since #376; the creator's page does now too, because the screen it used to stop on asked for
   * nothing the room cannot change afterwards — a name, a head and a colour that all stay changeable until READY, and
   * a choice of side that is a button beside it. Almost everyone opening a room means to ride in it.
   *
   * The exception is the creator of a **shared-TV** room, whose page is the room's screen rather than one of its
   * riders: it shows the arena the whole table watches, and taking a seat would turn it into a controller (ADR 042),
   * which has no arena, no QR and no room code at all. That page has a real choice to make — am I the TV, or am I
   * playing? — and it is the one place left where a form earns its keep. The phones in that room are unaffected: they
   * arrive by invite, as joiners. The mode is this browser's own stored setting, which is the one CREATE ROOM just
   * wrote; a joiner never consults it, so a stale copy of it cannot keep an invited device out of a seat.
   *
   * `display` is not a member and takes no seat; solo is seated by the runtime itself, with no room to arrive at.
   */
  readonly seatsItself;
  readyPlayers: readonly string[];
  // When Match Started, Kill / Miss, Seat Taken and Match Ended fire is `funnel.ts`; the render callback only feeds it.
  readonly funnel;
  readonly roomMetrics;
  lastRatedRound;
  lastRecap;
  rejoinPending;
  recapIsReady;
  /** The room's watching list from the last frame: the side-switch buttons read a name from it when pressed. */

  /** A colour asked for in the join form, sent once the room has seated this rider; the fold decides whether it sticks. */
  wantedColor: number | undefined;
  /** This device's own seat while the room waits in its lobby, as the last frame had it. */
  ownSeat: { name: string; slot: number; colorIndex: number } | undefined;
  /**
   * A move to another seat is a leave and a join, and a join takes the lowest free colour: the colour this rider wore
   * is asked for again once the room shows it in another seat than the one it left. Whichever seat that is: of two
   * quick clicks the room takes the first, and a refused move leaves the rider, and this, where they were.
   */
  movedColor: { from: number; colorIndex: number } | undefined;

  readonly benchmark;
  readonly reconciler;
  benchmarkInput: { seq: number; at: number } | undefined;

  lastBackdropRender;
  lastControls;
  lastSteering;
  // Development diagnostics: every device posts its runtime metrics and status changes to the dev server once a second.
  readonly telemetry;
  // A saved draft is the room's settings once its log entry folds, a tick or two later; until the folded settings move (or a second passes) the draft stays current.
  pendingSettings:
    { draft: RoomSettings; before: string; at: number } | undefined;
  // A terminal room close (4004) freezes this client: no further snapshots are applied and no input may leave, whatever a stale pointer or key does next.
  roomEnded;

  constructor(riderApp: RiderApp) {
    this.id = "";
    this.isHost = false;
    this.managerId = "";
    this.manages = false;
    this.joined = false;
    this.watching = false;
    this.settings = riderApp.page.assignment
      ? partySettings(
          riderApp.page.assignment.pick.preset,
          riderApp.page.assignment.shared,
          riderApp.page.assignment.round,
        )
      : loadRoomSettings(storage);
    this.seatsItself = !riderApp.page.party && riderApp.page.role === "joiner";
    this.readyPlayers = [];

    startAnalytics({
      role: riderApp.page.role,
      mode: this.settings.mode,
      solo: riderApp.page.solo,
    });

    track("App Opened");
    this.funnel = createFunnel(track, { now: () => Date.now(), storage });
    this.roomMetrics = createRoomMetrics();
    this.lastRatedRound = "";
    this.lastRecap = "";
    this.rejoinPending = false;
    this.recapIsReady = false;
    this.benchmark = riderApp.page.url.searchParams.get("benchmark") === "1";
    this.reconciler = new RiderReconciler();
    this.lastBackdropRender = 0;
    this.lastControls = "";
    this.lastSteering = "";
    this.telemetry = new Telemetry(
      riderApp.page.solo ? undefined : telemetryEndpoint(),
    );
    this.roomEnded = false;
  }
  /**
   * The name this device takes its seat under, without asking: its account's, the one it last played under on this
   * browser, or a plain one for a browser that has never played. None of them is a commitment — the room is where a
   * rider settles its name now, and NAME on its own row changes it until it is ready.
   */
  readonly openingName = openingName;
  readonly sample = (detail: object) => {
    if (this.benchmark)
      window.dispatchEvent(new CustomEvent("fuse-benchmark", { detail }));
  };
}
