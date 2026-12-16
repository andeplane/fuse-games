import type { RiderApp } from "./rider-app.js";
import { apiUrl } from "./endpoints.js";
import { GAME_ID } from "../shared/game-id.js";
import { requestedRoomSlot } from "fuse-ui";
import { riderColorIndex } from "../client/rider-colors.js";
import { node } from "./dom.js";
import { RoomRuntime } from "./room-runtime.js";
import { PeerTransport } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { read } from "./rider-services.js";
/** The transport's player-facing wording, in the game's voice. */
const TRANSPORT_COPY = {
  linking: "Connected · linking riders",
  protocolChanged: "Game protocol changed — reload this page",
  roomEnded: "Room ended — return to menu to start again",
  roomFull: "Room full (eight players, five spectators and TV)",
  hostAbsent: "the creator is not in the room yet",
};
export class RiderNetwork {
  // Solo is the same runtime with no transport: one rider and five AI riders fold the log locally.
  readonly runtime;
  // Link quality for the player: hidden unless asked for (?stats=1 or the menu), so a bad Wi-Fi is a fact, not a guess.
  readonly statsPanel;

  constructor(riderApp: RiderApp) {
    this.runtime = new RoomRuntime(
      riderApp.page.code,
      riderApp.session.settings,
      riderApp.updates.callbacks,
      riderApp.page.solo
        ? {
            humanName: read("fuse-riders-player-name") ?? undefined,
            ...(riderApp.page.localPlayers
              ? { localPlayers: riderApp.page.localPlayers.map((p) => p.name) }
              : {}),
          }
        : {
            transport: (events) =>
              new PeerTransport(
                riderApp.page.code,
                riderApp.page.token,
                events,
                {
                  extension: riderApp.menu.voice,
                  apiUrl,
                  gameId: GAME_ID,
                  maxFastBytes: MAX_PACKET_BYTES,
                  copy: TRANSPORT_COPY,
                },
              ),
            displayOnly: riderApp.page.displayOnly,
          },
    );

    riderApp.lobby.readyButton.onclick = () => {
      void riderApp.arena.audio.unlock();
      this.runtime.command({
        type: "ready",
        ready: !riderApp.session.readyPlayers.includes(riderApp.session.id),
      });
    };
    // The two sides of the room are one command apart, and neither leaves the room to cross. Which direction this is
    // comes from the room's own lists on the press rather than from the label the button was last drawn with, and so
    // does the name: a rider may rename itself while it sits here, and carrying a stale name across would undo that.
    // The head is the remembered one, since the watching list carries none — a seat is taken as this device rides.
    riderApp.lobby.switchButton.onclick = () => {
      const name =
        riderApp.session.snapshot?.players.find(
          (p) => p.id === riderApp.session.id,
        )?.name ?? riderApp.lobby.rosterView.watcherName(riderApp.session.id);
      if (name === undefined) return;
      if (!riderApp.session.watching) {
        this.runtime.command({ type: "spectate", name });
        return;
      }
      // Coming back to a seat asks for the colour this device last wore, exactly as an arriving one does: the join
      // itself carries no colour and hands out the lowest free one, so without this a rider that stepped out to watch
      // for a round would come back in whatever was free. `joinForm.colors` holds what the fold last gave this device
      // (the frame loop syncs it, and nothing can change it while watching — the picker is not offered), and
      // `wantedColor` is the arrival path's own single follow-up, sent once the room lists a seat here.
      //
      // `command` answers false only where this device writes the log itself; a guest's join is posted to the manager
      // and answered true whatever the manager goes on to decide. So this is not a "the join was accepted" guard, and
      // nothing here needs one: `wantedColor` is only ever spent on this device's own row, in the colour this device
      // was already wearing, and it is dropped after one attempt whether or not the fold takes it.
      const sent = this.runtime.command({
        type: "join",
        name,
        avatarId: riderApp.entry.joinForm.picker.selected(),
      });
      riderApp.session.wantedColor = sent
        ? riderColorIndex(riderApp.entry.joinForm.colors.selected())
        : undefined;
    };

    riderApp.lobby.start.onclick = () => {
      void riderApp.arena.audio.unlock();
      this.runtime.command({
        type: "action",
        action:
          riderApp.session.snapshot?.phase === "matchOver"
            ? "rematch"
            : "start",
      });
    };

    riderApp.arena.announceAction.onclick = () =>
      riderApp.page.solo
        ? riderApp.lobby.start.click()
        : riderApp.lobby.readyButton.click();

    riderApp.lobby.addAI.onclick = () =>
      this.runtime.command({
        type: "bot",
        action: "add",
        slot: requestedRoomSlot(riderApp.lobby.addAI),
      });
    this.statsPanel = node("pre", "", "net-stats");

    this.statsPanel.hidden =
      riderApp.page.solo || !riderApp.page.url.searchParams.has("stats");

    riderApp.page.app.append(this.statsPanel);

    riderApp.lobby.reset.onclick = () =>
      this.runtime.command({ type: "action", action: "lobby" });
  }
}
