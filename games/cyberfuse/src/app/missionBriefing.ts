import { cyberfuseGame, type CyberfuseSettings } from "../game/index.js";
import type { RoomView } from "./room.js";
import type { CyberfuseCallbacks } from "./runtime.js";
import {
  rememberMissionPassword,
  missionPassword,
} from "../progression/index.js";

type RoomFrame = Parameters<CyberfuseCallbacks["state"]>[0];
export function showBriefing(
  view: RoomView,
  frame: RoomFrame,
  current: CyberfuseSettings,
) {
  const {
    start,
    manager,
    display,
    addBot,
    note,
    shared,
    solo,
    difficulty,
    secondKit,
    runtime,
    briefing,
    ownSeat,
    me,
  } = view;
  start.hidden = !manager || display;
  start.disabled = !frame.players.length;
  addBot.hidden =
    !manager ||
    display ||
    frame.players.length >= cyberfuseGame.seating.capacity;
  note.textContent = manager ? "" : "Waiting for the host to start";
  shared.update(current.display, manager && !display && !solo);
  difficulty.update(current, manager && !display);
  if (secondKit)
    secondKit.update(current, {
      host: false,
      slot: 1,
      cooperative: true,
      kitOnly: true,
      personalKit: frame.loadouts[runtime.localPlayerIds[1]!] ?? [],
    });
  briefing.update(current, {
    host: manager && !display,
    slot: ownSeat?.slot ?? -1,
    cooperative: frame.players.length > 1,
    personalKit: frame.loadouts[me] ?? [],
  });
}

export function showIntermission(
  view: RoomView,
  frame: RoomFrame,
  current: CyberfuseSettings,
) {
  const {
    endTitle,
    next,
    secondBetween,
    runtime,
    betweenBrief,
    manager,
    display,
    ownSeat,
    me,
  } = view;
  endTitle.textContent =
    current.mode === "dogfight" ? "Bout complete" : "Mission complete";
  next.textContent = current.mode === "dogfight" ? "Next round" : "Deploy";
  const cooperative =
    (frame.world?.actors.filter((a) => a.seat !== null).length ?? 1) > 1;
  if (secondBetween)
    secondBetween.update(current, {
      missionIndex: frame.round,
      host: false,
      slot: 1,
      cooperative: true,
      kitOnly: true,
      personalKit: frame.loadouts[runtime.localPlayerIds[1]!] ?? [],
    });
  betweenBrief.update(current, {
    missionIndex: frame.round,
    host: manager && !display,
    between: true,
    slot: ownSeat?.slot ?? -1,
    cooperative,
    personalKit: frame.loadouts[me] ?? [],
  });
  syncAccessCode(view, frame, current, cooperative);
  view.next.hidden = !manager || display;
}

function syncAccessCode(
  view: RoomView,
  frame: RoomFrame,
  current: CyberfuseSettings,
  cooperative: boolean,
) {
  const { accessCode, ownSeat, runtime } = view;
  accessCode.hidden = current.mode === "dogfight";
  if (!accessCode.hidden) {
    const code = missionPassword(
      current.campaign ?? 0,
      frame.round,
      0,
      cooperative,
    );
    accessCode.textContent = "Mission password · " + code;
    if (
      ownSeat &&
      runtime.confirmedFrame()?.phase === "between" &&
      runtime.confirmedFrame()?.round === frame.round &&
      accessCode.dataset.saved !== code
    ) {
      rememberMissionPassword(
        view.store,
        current.campaign ?? 0,
        frame.round,
        0,
        cooperative,
      );
      accessCode.dataset.saved = code;
    }
  }
}
