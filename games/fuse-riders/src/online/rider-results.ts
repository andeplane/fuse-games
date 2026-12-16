import type { RiderApp } from "./rider-app.js";
import { apiUrl } from "./endpoints.js";
import { remembersSignIn, signedInToken, accountUsername } from "./account.js";
import {
  buildRoundReport,
  sendMatchReport,
  buildMatchReport,
} from "./match-report.js";
import { type RoomSettings } from "../engine/room-settings.js";
import { setIfChanged } from "./dom.js";
import { recapReady } from "./room-presenter.js";
import type { RoomFrame } from "./rider-types.js";

const PENDING_SETTINGS_MS = 1000;
export class RiderResults {
  private readonly riderApp: RiderApp;

  constructor(riderApp: RiderApp) {
    this.riderApp = riderApp;
  }

  rateRound(state: RoomFrame) {
    const roundReport =
      this.riderApp.page.party ||
      this.riderApp.page.localPlayers ||
      (this.riderApp.page.solo && !remembersSignIn())
        ? undefined
        : buildRoundReport(
            state.decidedRound,
            this.riderApp.session.id,
            this.riderApp.network.runtime.confirmedTick(),
          );
    const ratingKey = roundReport
      ? JSON.stringify([
          roundReport.result.matchId,
          roundReport.result.round,
          this.riderApp.session.id,
        ])
      : "";
    if (roundReport && ratingKey !== this.riderApp.session.lastRatedRound) {
      this.riderApp.session.lastRatedRound = ratingKey;
      void sendMatchReport(
        apiUrl(
          this.riderApp.page.solo
            ? "/api/me/round-results"
            : `/api/rooms/${this.riderApp.page.code}/round-results`,
        ),
        roundReport,
        {
          fetch: (input, init) => fetch(input, init),
          roomToken: this.riderApp.page.token,
          identityToken: signedInToken,
          identityRequired: this.riderApp.page.solo,
        },
      ).then(() => this.riderApp.menu.roomAccount.refresh());
    }
  }

  receiveSnapshot(state: RoomFrame, rules: RoomSettings) {
    const matchId = state.matchId;
    this.riderApp.session.snapshot = state;
    this.riderApp.session.readyPlayers = state.readyPlayers;
    this.riderApp.arena.renderScope = `${matchId}:${state.round}`;
    if (
      this.riderApp.session.pendingSettings &&
      (JSON.stringify(rules) !== this.riderApp.session.pendingSettings.before ||
        performance.now() - this.riderApp.session.pendingSettings.at >
          PENDING_SETTINGS_MS)
    )
      this.riderApp.session.pendingSettings = undefined;
    this.riderApp.session.settings =
      this.riderApp.session.pendingSettings?.draft ?? rules;
    this.riderApp.session.sample({
      kind: "snapshot",
      at: performance.now(),
      authorityScope: this.riderApp.arena.renderScope,
      matchId,
      round: state.round,
      tick: state.tick,
      phase: state.phase,
      phaseEndsAtTick: state.phaseEndsAtTick,
      playerId: this.riderApp.session.id,
      heldMotion: this.riderApp.network.runtime.heldControls(
        this.riderApp.session.id,
      ),
      players: state.players.map((p) => ({
        id: p.id,
        slot: p.slot,
        alive: p.alive,
        x: p.x,
        y: p.y,
        angle: p.angle,
        heldMotion: this.riderApp.network.runtime.heldControls(p.id),
        bombReadyAtTick: p.bombReadyAtTick,
        bombChargeStartedTick: p.bombChargeStartedTick,
      })),
      leaderboard: state.leaderboard,
      metrics: this.riderApp.network.runtime.metrics(),
    });
    this.riderApp.arena.audio.director.message({
      type: "snapshot",
      matchId,
      round: state.round,
      tick: state.tick,
      state,
    });
  }

  prepareRecap(state: RoomFrame) {
    // The final-round pause keeps the arena visible until phaseEndsAtTick; the report opens once per match afterwards and stays reopenable.
    this.riderApp.session.recapIsReady =
      !this.riderApp.page.party && recapReady(state);
    setIfChanged(
      this.riderApp.entry.results,
      "hidden",
      !this.riderApp.session.recapIsReady,
    );
    // Every device dismisses the report when the shared state moves on, including peers that did not click REMATCH.
    if (!this.riderApp.session.recapIsReady)
      this.riderApp.lobby.dialogs.close("recap");
    if (state.phase === "lobby") this.riderApp.session.lastRecap = "";
  }

  updateRecap(state: RoomFrame) {
    if (!this.riderApp.layout.screen.arenaHidden)
      this.riderApp.arena.replay.observe(
        state,
        state.matchId,
        performance.now(),
      );
    // Opened after the layout above so the close button can say where it lands.
    if (
      this.riderApp.session.recapIsReady &&
      this.riderApp.session.lastRecap !== String(state.phaseEndsAtTick)
    ) {
      this.riderApp.session.lastRecap = String(state.phaseEndsAtTick);
      if (!this.riderApp.layout.screen.controllerOnly)
        this.riderApp.menu.openRecap();
      this.reportResult(state);
    }
  }

  private reportResult(state: RoomFrame) {
    // Every rider's device reports the result it computed; the room service keeps one that a majority agree on
    // (README, "Login and match history"). Only state the match froze goes in: devices open the recap at different moments.
    const report =
      this.riderApp.page.localPlayers ||
      (this.riderApp.page.solo && !remembersSignIn())
        ? undefined
        : buildMatchReport(
            {
              matchId: state.matchId,
              matchLength: state.matchLength,
              ...(state.matchWinnerId === undefined
                ? {}
                : { matchWinnerId: state.matchWinnerId }),
              matchStats: state.matchStats,
              matchFinishers: state.matchFinishers,
              players: state.players,
            },
            this.riderApp.session.id,
            this.riderApp.page.solo ? accountUsername() : undefined,
          );
    if (report)
      void sendMatchReport(
        apiUrl(
          this.riderApp.page.solo
            ? "/api/me/results"
            : `/api/rooms/${this.riderApp.page.code}/results`,
        ),
        report,
        {
          fetch: (input, init) => fetch(input, init),
          roomToken: this.riderApp.page.token,
          identityToken: signedInToken,
          identityRequired: this.riderApp.page.solo,
        },
      );
  }
}
