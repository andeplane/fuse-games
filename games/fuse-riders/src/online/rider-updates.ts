import type { RiderApp } from "./rider-app.js";
import { partyResult } from "./party.js";
import { GAME_ID } from "../shared/game-id.js";
import { type RoomSettings } from "../engine/room-settings.js";
import { LAST_ROOM_KEY } from "./landing-route.js";
import { type Callbacks } from "./room-runtime.js";
import { presentStatus } from "./room-presenter.js";
import { eliminationLine } from "../client/arena-announcer.js";
import type { RoomFrame } from "./rider-types.js";
import { read, storage, save } from "./rider-services.js";

const USER_AGENT_LIMIT = 80;
const ELIMINATION_VIBRATION_MS = 180;
export class RiderUpdates {
  private readonly riderApp: RiderApp;

  readonly callbacks: Callbacks;

  constructor(riderApp: RiderApp) {
    this.riderApp = riderApp;
    this.callbacks = {
      // A host key the server rejects is a stale guest identity from an older build or a reused code: keep the identity under the peer key and re-enter as a joiner.
      ready: this.onReady,
      kicked: this.onKicked,
      // The change guard compares raw wordings, not the displayed one: three flattened states would log a "change" for every distinct runtime message and hide the one that actually changed.
      status: this.onStatus,
      // An ended room is no longer joined play (#44): the thirds controller gives way to the ordinary header so the status
      // reads without opening ☰ MENU. `controller-only` is only ever recomputed from a state update, and none arrives after the end.
      ended: this.onEnded,
      event: this.onEvent,
      state: this.receiveFrame,
    };
  }

  private readonly onReady: Callbacks["ready"] = (peerId, host) => {
    const { riderApp } = this;
    if (!riderApp.page.party && riderApp.page.role === "host" && !host) {
      save(`fuse-peer-${riderApp.page.code}`, riderApp.page.token);
      riderApp.page.forgetHostToken();
      location.reload();
      return;
    }
    riderApp.session.id = peerId;
    riderApp.session.isHost = host;
    // A display has no account and a solo run is not an online room; a rider tells friends where it is, and can invite them.
    if (
      !riderApp.page.party &&
      !riderApp.page.displayOnly &&
      !riderApp.page.solo
    )
      riderApp.menu.roomFriends.setRoom({
        code: riderApp.page.code,
        memberId: peerId,
        gameId: GAME_ID,
        token: riderApp.page.token,
      });
    riderApp.entry.joinForm.ready();
    riderApp.lobby.hostControls.hidden = !host;
    riderApp.session.telemetry.identify({
      room: riderApp.page.code,
      id: peerId,
      role: host ? "creator" : riderApp.page.displayOnly ? "display" : "guest",
      ua: navigator.userAgent.slice(0, USER_AGENT_LIMIT),
    });
  };
  private readonly onKicked: Callbacks["kicked"] = () => {
    const { riderApp } = this;
    riderApp.page.party?.error("Your seat was removed from Fuse Riders.");
    riderApp.entry.kickedFromRoom = true;
    riderApp.entry.kickedNote.hidden = false;
  };
  private readonly onStatus: Callbacks["status"] = (text) => {
    const { riderApp } = this;
    if (riderApp.page.localPlayers && text.startsWith("Solo"))
      text = `Local · ${riderApp.page.localPlayers.length} players on this computer`;
    if (riderApp.entry.rawStatus !== text)
      riderApp.session.telemetry.log("status", { text });
    riderApp.entry.rawStatus = text;
    this.showRoomStatus(text);
    if (!riderApp.entry.booted) riderApp.entry.bootTick();
    if (riderApp.session.roomEnded) {
      riderApp.arena.notice.textContent = text;
      riderApp.entry.overNote.textContent = text;
    }
  };
  private readonly onEnded: Callbacks["ended"] = () => {
    const { riderApp } = this;
    if (riderApp.page.party) {
      riderApp.session.roomEnded = true;
      riderApp.input.clearControls();
      riderApp.entry.bootDone();
      return riderApp.page.party.error("The Fuse Riders room ended.");
    }
    riderApp.arena.powerStatus.hidden = true;
    riderApp.entry.bootDone();
    riderApp.session.roomEnded = true;
    riderApp.menu.stopRoomReplay();

    this.clearRoomIdentity();

    riderApp.menu.showEndedCard();
  };
  private readonly onEvent: Callbacks["event"] = (
    event,
    matchId,
    round,
    tick,
  ) => {
    const { riderApp } = this;
    riderApp.arena.audio.director.message({
      type: "event",
      matchId,
      round,
      tick,
      event,
    });
    riderApp.session.sample({
      kind: "event",
      at: performance.now(),
      event,
      matchId,
      round,
      tick,
    });
    riderApp.session.telemetry.log("event", {
      type: event.type,
      matchId,
      round,
      tick,
    });
    if (event.type === "moment")
      riderApp.arena.replay.moment(event.moment, matchId, round);
    if (riderApp.session.roomEnded) return;
    if (event.type === "explosion") riderApp.arena.shake();
    this.showElimination(event);
  };

  private readonly receiveFrame = (state: RoomFrame, rules: RoomSettings) => {
    if (this.riderApp.session.roomEnded) return;
    const confirmed = this.riderApp.network.runtime.confirmedFrame();
    this.riderApp.page.party?.tick(
      this.riderApp.network.runtime,
      partyResult(confirmed?.decidedRound),
    );
    // Every replica folds the same log, so every screen names the same host — including the host's own screen.
    this.riderApp.session.managerId = state.managerId;
    // The creator's own page keeps its controls even where the log hands the crown on: a creator that took no seat is
    // in the room and can see it, and the fold accepts its management entries whatever it says about the crown.
    this.riderApp.session.manages =
      !this.riderApp.page.party &&
      this.riderApp.session.id !== "" &&
      (this.riderApp.session.managerId === this.riderApp.session.id ||
        this.riderApp.session.isHost) &&
      !this.riderApp.entry.replacedHost;
    if (
      this.riderApp.session.snapshot &&
      this.riderApp.session.snapshot.phase !== state.phase
    )
      this.riderApp.input.clearControls();
    this.riderApp.session.funnel.onFrame(state, {
      playerId: this.riderApp.session.id,
      host: this.riderApp.session.isHost,
      confirmedTick: this.riderApp.network.runtime.confirmedTick(),
      confirmedRoundFrame: confirmed,
      party: !!this.riderApp.page.party,
      rules,
    });
    // The party assigns seats and starts the round. Keep the boot card up
    // instead of briefly exposing the standalone room's setup controls.
    if (this.riderApp.page.party && state.phase === "lobby") return;
    this.riderApp.entry.bootDone();
    this.riderApp.results.rateRound(state);
    this.riderApp.results.receiveSnapshot(state, rules);
    this.renderRoom(state);
  };

  private renderRoom(state: RoomFrame) {
    const { player, watcher } = this.riderApp.members.syncMembership(state);
    const view = this.riderApp.members.roomView(state);
    this.riderApp.members.updateJoinControls(view);
    this.riderApp.members.recoverSeat(state, player, watcher);
    this.riderApp.lobby.rosterView.updateLobby(
      view,
      this.riderApp.lobby.switchButton,
    );
    this.riderApp.results.updateRecap(state);
    this.riderApp.actions.updateFire(view);
    this.riderApp.lobby.rosterView.updateStandings(
      state,
      view,
      this.riderApp.layout.screen,
    );
    this.riderApp.actions.updateActions(state, view);
    this.riderApp.actions.updateVoiceRoster(state);
    this.riderApp.actions.announceRound(state, view);
    this.riderApp.actions.updatePhoneHud(player, view);
  }

  private showRoomStatus(text: string) {
    const view = presentStatus(text);
    this.riderApp.entry.status.textContent = view.text;
    this.riderApp.entry.status.title = view.raw;
    this.riderApp.entry.status.dataset.raw = view.raw;
    this.riderApp.entry.status.dataset.tone = view.tone;
    this.riderApp.lobby.arcadeConnection.textContent = view.text;
    this.riderApp.lobby.arcadeConnection.dataset.tone = view.tone;
    this.riderApp.lobby.arcadeConnection.title = view.raw;
    // A replaced host tab cannot act on the room any more: its actions go away and one button reclaims hosting (a reload re-authenticates with the stored token).
    this.riderApp.entry.statusAction.hidden = !view.action;
    this.riderApp.entry.statusAction.textContent = view.action ?? "RETRY";
    if (view.replaced) {
      this.riderApp.entry.replacedHost = true;
      this.riderApp.lobby.hostControls.hidden = true;
      this.riderApp.arena.announceAction.hidden = true;
    }
  }

  private showElimination(event: Parameters<Callbacks["event"]>[0]) {
    const line = eliminationLine(
      event,
      this.riderApp.session.snapshot?.players ?? [],
      this.riderApp.session.id,
      this.riderApp.session.snapshot?.map,
    );
    if (!line) return;
    this.riderApp.arena.feedLine(line);
    if (
      event.type === "playerEliminated" &&
      event.playerId === this.riderApp.session.id
    ) {
      this.riderApp.arena.shake();
      if (navigator.userActivation?.hasBeenActive)
        navigator.vibrate?.(ELIMINATION_VIBRATION_MS);
    }
  }

  private clearRoomIdentity() {
    if (this.riderApp.page.role === "host")
      this.riderApp.page.forgetHostToken();
    if (read(LAST_ROOM_KEY) === this.riderApp.page.code)
      storage.removeItem(LAST_ROOM_KEY);
  }
}
