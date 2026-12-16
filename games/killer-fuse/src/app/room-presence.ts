import { partyResult } from "./party.js";
import type { Frame } from "fuse-netcode";
import { type View, type Settings } from "../online/index.js";
import { soloSetup } from "./solo-seat.js";
import { type PageModel } from "./presenter.js";
import { createReceiptReporter } from "fuse-ui/receipt-reporting";
import { dueReports } from "./reports.js";
import type { GameRoom } from "./room.js";
import { GAME, social, endpoints, party } from "./page-services.js";

export function createRoomPresence(game: GameRoom) {
  const { session } = game.access;

  // ---- the runtime ----
  const reportReceipts = createReceiptReporter({
    due: dueReports,
    gameId: GAME,
    display: game.access.role === "display",
    scope:
      session.kind === "room"
        ? { kind: "room", code: game.access.code, token: session.token }
        : { kind: "solo", signedIn: () => social.isSignedIn() },
    apiUrl: endpoints.apiUrl,
    fetch: social.reportFetch,
    playerId: () => game.access.viewer.me,
    confirmedTick: () => game.network.runtime.confirmedTick(),
  });
  let joinSent = false;
  function syncArenaMenu(
    frame: Frame<View>,
    roomSettings: Settings,
    next: PageModel,
  ) {
    const spectator = game.access.display || !next.seated;
    game.menu.actions.update({
      canLeave: !party,
      canLobby: !party && next.host && frame.stage !== "lobby",
      display: game.access.display,
      touch: game.access.coarse || roomSettings.display,
      spectator,
    });
    // For the browser smoke and the stylesheet.
    game.layout.main.dataset.stage = frame.stage;
    game.layout.main.dataset.round = String(frame.round);
    game.layout.main.dataset.winner =
      frame.stage === "over" ? String(frame.winner) : "";
  }

  function joinRememberedSeat(next: PageModel) {
    // A page that loads into a room with a name remembered from before (a reload frees a lobby seat) joins under
    // it once; a name typed on this page joins only through JOIN. The host is seated the same way, in the first
    // free seat: opening a room is taking a seat, and SIT HERE moves anyone to another.
    if (
      !party &&
      next.askName &&
      next.canJoin &&
      game.admission.remembered &&
      !joinSent
    ) {
      joinSent = true;
      game.network.runtime.command({
        type: "join",
        name: game.admission.remembered,
      });
    }
    if (next.seated) joinSent = false;
  }

  function reportOutcome() {
    const state = game.network.runtime.roomState();
    if (party)
      party.tick(
        game.network.runtime,
        partyResult(game.network.runtime.confirmedFrame()),
      );
    else reportReceipts(state);
  }
  return { syncArenaMenu, joinRememberedSeat, reportOutcome };
}

export function prepareSoloLobby(
  game: GameRoom,
  frame: Frame<View>,
  next: PageModel,
) {
  // Solo: the runtime opens the room already playing in the first slot. Send that match back to the lobby once,
  // restore the role this device chose last, and then leave the six slots and START to the player.
  if (!game.access.solo || game.access.lesson || game.admission.soloSteer.done)
    return;
  const step = soloSetup(
    { stage: frame.stage, slot: next.arena.localSlot },
    game.admission.soloSlot,
    game.admission.soloSteer,
  );
  game.admission.soloSteer = step.steer;
  if (step.action === "lobby")
    game.network.runtime.command({ type: "action", action: "lobby" });
  else if (step.action === "seat" && game.admission.soloSlot !== undefined)
    game.network.runtime.seat(game.admission.soloSlot);
}
