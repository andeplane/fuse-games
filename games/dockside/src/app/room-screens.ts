import type { RoomFrame } from "./play-history.js";
import { COLORS } from "./arena.js";
import { requestedRoomSlot } from "fuse-ui";
import type { GameRoom } from "./dockside-room.js";

function lobbyMembers(
  frame: RoomFrame,
  seats: RoomFrame["seats"],
  host: boolean,
) {
  return seats.map((s) => ({
    id: s.id,
    slot: s.slot,
    name: s.name,
    status: s.bot ? "AI" : s.connected ? "READY" : "AWAY",
    avatar: s.avatarId,
    removableBot: s.bot && host,
    host: s.id === frame.managerId,
    color: COLORS[s.slot]!,
  }));
}

export function createRoomScreens(game: GameRoom) {
  function syncControls(frame: RoomFrame, liveMatch: boolean, slot: number) {
    if (
      game.table.playing &&
      (!(liveMatch && slot >= 0) || game.table.controlsMatch !== frame.matchId)
    )
      game.table.controls.resetMatch();
    game.table.playing = liveMatch && slot >= 0;
    game.table.playScreen.update(
      game.table.playing && !game.access.viewer.shared,
    );
    game.table.controlsMatch = frame.matchId;
  }

  function showMenus(
    frame: RoomFrame,
    {
      slot,
      touch,
      pendingResult,
    }: { slot: number; touch: boolean; pendingResult: boolean },
  ) {
    const inLobby = frame.stage === "lobby",
      liveMatch = frame.stage === "running",
      w = frame.world;
    game.menu.element.update({
      canLobby:
        game.access.viewer.host &&
        !game.access.display &&
        !inLobby &&
        !pendingResult,
      display: game.access.display,
      touch,
      spectator: slot < 0,
    });
    game.menu.roundControls.update({
      round: frame.matchId,
      visible: liveMatch && !!w && w.tick < 65,
      display: game.access.display,
      touch,
      spectator: slot < 0,
    });
  }

  function joinRememberedSeat(
    askName: boolean,
    mine: RoomFrame["seats"][number] | undefined,
  ) {
    game.lobby.nameEntry.form.hidden = !askName;
    if (askName && game.history.remembered && !game.history.joinSent) {
      game.history.joinSent = true;
      game.network.runtime.command({
        type: "join",
        slot: requestedRoomSlot(game.lobby.nameEntry.form),
        name: game.history.remembered,
      });
    }
    if (mine) game.history.joinSent = false;
  }

  function showLobby(
    frame: RoomFrame,
    seats: RoomFrame["seats"],
    inLobby: boolean,
  ) {
    game.lobby.roster.update(
      lobbyMembers(frame, seats, game.access.viewer.host),
    );
    game.lobby.start.hidden = !game.access.viewer.host || game.access.display;
    game.lobby.start.disabled = seats.length !== 2;
    game.lobby.addBot.hidden =
      !game.access.viewer.host || game.access.display || seats.length >= 2;
    game.lobby.lobbyNote.textContent =
      seats.length < 2 ? "Invite a second pilot or add a practice pilot." : "";
    game.lobby.sharedTv.update(
      game.access.viewer.shared,
      game.access.viewer.host &&
        !game.access.display &&
        !game.access.solo &&
        inLobby,
    );
  }
  return { syncControls, showMenus, joinRememberedSeat, showLobby };
}
