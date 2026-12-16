import type { RiderApp } from "./rider-app.js";
import { accountUsername } from "./account.js";
import { riderColorIndex, type RiderColorId } from "../client/rider-colors.js";
import { setIfChanged } from "./dom.js";
import { roomScreen } from "./room-screen.js";
import { presentRoom, type RoomView } from "./room-presenter.js";
import type { RoomFrame, RoomPlayer, SpectatorView } from "./rider-types.js";
import { read, storage } from "./rider-services.js";

export class RiderMembers {
  private readonly riderApp: RiderApp;

  constructor(riderApp: RiderApp) {
    this.riderApp = riderApp;
  }

  private syncSeatColor(state: RoomFrame, player: RoomPlayer | undefined) {
    // Seated at last: ask for the colour the join form chose, once. The join gave this rider the lowest free colour,
    // so it already has one; this is the preference on top, and a single attempt is right because the fold's answer
    // is final — a colour someone else holds stays theirs rather than being retried every frame.
    this.riderApp.session.ownSeat =
      player && state.phase === "lobby" && !this.riderApp.page.localPlayers
        ? {
            name: player.name,
            slot: player.slot,
            colorIndex: riderColorIndex(player.color),
          }
        : undefined;
    if (!this.riderApp.session.ownSeat)
      this.riderApp.session.movedColor = undefined;
    else if (
      this.riderApp.session.movedColor &&
      this.riderApp.session.movedColor.from !==
        this.riderApp.session.ownSeat.slot
    ) {
      const asked = this.riderApp.session.movedColor.colorIndex;
      this.riderApp.session.movedColor = undefined;
      if (this.riderApp.session.ownSeat.colorIndex !== asked)
        this.riderApp.network.runtime.command({
          type: "color",
          colorIndex: asked,
        });
    }
    this.applyWantedColor(player);
  }

  private applyWantedColor(player: RoomPlayer | undefined) {
    if (!player || this.riderApp.session.wantedColor === undefined) return;
    const asked = this.riderApp.session.wantedColor;
    this.riderApp.session.wantedColor = undefined;
    if (riderColorIndex(player.color) !== asked)
      this.riderApp.network.runtime.command({
        type: "color",
        colorIndex: asked,
      });
  }

  private rememberAppearance(state: RoomFrame, player: RoomPlayer | undefined) {
    // What this rider actually wears is what the browser remembers, so the next room opens on the name, colour and
    // head it wore rather than on ones it asked for and did not get.
    if (this.riderApp.page.party || !player || this.riderApp.page.localPlayers)
      return;
    this.riderApp.entry.joinForm.colors.sync(player.color as RiderColorId);
    this.riderApp.entry.joinForm.picker.sync(player.avatarId);
    if (read("fuse-riders-player-name") !== player.name)
      storage.setItem("fuse-riders-player-name", player.name);
    // A signed-in rider rides under its account's name. The username can arrive after the seat did (an invite
    // link on a new phone fetches it), and there is no form left to write it into, so the room is told instead —
    // once, while this rider is still deciding, because a refusal is the room's answer and not worth repeating.
    const account = accountUsername();
    if (
      account &&
      account !== player.name &&
      !this.riderApp.entry.accountNameSent &&
      state.phase === "lobby" &&
      !this.riderApp.session.readyPlayers.includes(this.riderApp.session.id)
    ) {
      this.riderApp.entry.accountNameSent = true;
      this.riderApp.network.runtime.command({ type: "join", name: account });
    }
  }

  syncMembership(state: RoomFrame) {
    const player = state.players.find(
      (player) => player.id === this.riderApp.session.id,
    );
    this.riderApp.results.prepareRecap(state);
    this.riderApp.session.joined = Boolean(player);
    this.syncSeatColor(state, player);
    this.rememberAppearance(state, player);
    // A watcher is in the room, not queuing at its door: it gets the arena and the lists, never the join card or the controls.
    const watcher = state.spectators.find(
      (seat) => seat.id === this.riderApp.session.id,
    );
    this.riderApp.session.watching = Boolean(watcher);
    if (
      (this.riderApp.session.joined || this.riderApp.session.watching) &&
      !this.riderApp.entry.wasInRoom
    )
      this.riderApp.entry.kickedFromRoom = false;
    this.riderApp.entry.wasInRoom =
      this.riderApp.session.joined || this.riderApp.session.watching;
    if (this.riderApp.entry.wasInRoom) this.riderApp.entry.everInRoom = true;
    setIfChanged(
      this.riderApp.entry.kickedNote,
      "hidden",
      !this.riderApp.entry.kickedFromRoom,
    );
    return { player, watcher };
  }

  roomView(state: RoomFrame) {
    // The screen, once per frame: every class and every arena/lobby visibility below follows from it.
    this.riderApp.layout.showScreen(
      roomScreen(this.riderApp.layout.screenInput()),
    );
    return presentRoom({
      state,
      spectators: state.spectators,
      readyPlayers: this.riderApp.session.readyPlayers,
      playerId: this.riderApp.session.id,
      manages: this.riderApp.session.manages,
      managerId: this.riderApp.session.managerId,
      replacedHost: this.riderApp.entry.replacedHost,
      creator: this.riderApp.session.isHost,
      hostPresent: this.riderApp.network.runtime.hostPresent,
      solo: this.riderApp.page.solo,
      displayOnly: this.riderApp.page.displayOnly,
      lobbyCard: this.riderApp.layout.screen.lobbyCard,
      joining: this.riderApp.layout.screen.joining,
      phoneLobby: this.riderApp.layout.screen.mobile.lobby,
      mobileActive: this.riderApp.layout.screen.mobile.active,
      bombHeld: this.riderApp.input.inputState.isHeld("bomb"),
    });
  }

  updateJoinControls(view: RoomView) {
    // Every write below goes through setIfChanged: the view is rewritten each frame, and an unchanged value must not touch the DOM.
    setIfChanged(this.riderApp.entry.joinPanel, "hidden", view.joinPanelHidden);
    setIfChanged(
      this.riderApp.entry.joinForm.element,
      "hidden",
      view.joinPanelHidden,
    );
    // Name, head and colour are one choice in three parts: all three are offered while this rider is in the lobby
    // and not yet ready, all three leave together, and a picker left open closes when the round starts. They are
    // one element now, so the group goes rather than three buttons agreeing to.
    setIfChanged(
      this.riderApp.lobby.riderControls,
      "hidden",
      view.avatarHidden,
    );
    if (view.avatarHidden) {
      this.riderApp.lobby.dialogs.close("avatar");
      this.riderApp.lobby.dialogs.close("riderColor");
      this.riderApp.lobby.dialogs.close("riderName");
    }
    setIfChanged(this.riderApp.lobby.controls, "hidden", view.controlsHidden);
  }

  private arriving() {
    // The room is the join screen: a device the room does not list yet takes a seat by itself, wearing whatever
    // it wore last, and settles its name, head, colour and side in the room rather than in a form in front of it
    // (`docs/design/room-is-the-join-screen.md`). The creator's page arrives this way too — it has no more to
    // decide before riding than an invited one does.
    //
    // Only on arrival, which is what `wasInRoom` says: a device this page has already seen listed and no longer
    // does was taken out of the room, and taking itself straight back in would undo that. A kick is the case that
    // matters, and the `kicked` message is no use for it — the manager sends it only after folding the `LEAVE`,
    // so it is a network hop behind the fold that both replicas apply at the same instant, and an auto-join keyed
    // on the message would already be at the manager before the notice arrived. It is also what keeps a watcher
    // the room dropped (a phone asleep across a round boundary, `dropAbsentSpectators`) from coming back as a
    // rider it never asked to be. Both land on the join card instead, which is what that card is for now. A page
    // reload clears this and seats the device again: reloading is asking to come back.
    return (
      this.riderApp.session.seatsItself &&
      !this.riderApp.session.joined &&
      !this.riderApp.session.watching &&
      !this.riderApp.entry.everInRoom &&
      !this.riderApp.page.displayOnly &&
      !this.riderApp.entry.kickedFromRoom &&
      !this.riderApp.session.roomEnded
    );
  }

  private reconnectWatcher(watcher: SpectatorView) {
    if (this.riderApp.session.rejoinPending) return;
    this.riderApp.session.rejoinPending = true;
    this.riderApp.network.runtime.command({
      type: "spectate",
      name: watcher.name,
    });
  }

  recoverSeat(
    state: RoomFrame,
    player: RoomPlayer | undefined,
    watcher: SpectatorView | undefined,
  ) {
    // A rider the room still lists as offline (page reload mid-round) reconnects by itself; anyone absent goes through the join card.
    // A watcher the room still lists does the same, asking for its place in the watching list back rather than for a seat.
    if (
      !this.riderApp.page.party &&
      player &&
      !player.connected &&
      !this.riderApp.page.displayOnly
    ) {
      if (!this.riderApp.session.rejoinPending) {
        this.riderApp.session.rejoinPending = true;
        this.riderApp.network.runtime.command({
          type: "join",
          name: player.name,
          avatarId: player.avatarId,
        });
      }
    } else if (
      watcher &&
      !watcher.connected &&
      !this.riderApp.page.displayOnly
    ) {
      this.reconnectWatcher(watcher);
    } else if (this.arriving()) {
      this.takeFirstSeat(state);
    } else this.riderApp.session.rejoinPending = false;
  }
  private takeFirstSeat(state: RoomFrame) {
    if (this.riderApp.entry.seatingSince === 0)
      this.riderApp.entry.seatingSince = performance.now();
    if (!this.riderApp.session.rejoinPending) {
      this.riderApp.session.rejoinPending = true;
      this.riderApp.session.wantedColor = riderColorIndex(
        this.riderApp.entry.joinForm.colors.selected(),
      );
      this.riderApp.network.runtime.command({
        type: "join",
        name: this.riderApp.session.openingName(state.players.length),
        avatarId: this.riderApp.entry.joinForm.picker.selected(),
      });
    }
  }
}
