import "fuse-ui/social.css";
import "fuse-ui/components.css";
import "fuse-ui/results.css";
import "./online.css";
import { connectRoom } from "./room-connection.js";
import { DEFAULT_SETTINGS } from "../online/game.js";
import type { BombersCallbacks } from "../online/runtime.js";
import { bindRoomControls } from "./room-controls.js";
import { buzz, present, trouble, type Viewer } from "./presenter.js";
import { flags } from "./room-environment.js";
import { createRoomScene } from "./room-scene.js";
import {
  prepareRoom,
  type RoomOptions,
  type RoomRoute,
} from "./room-session.js";
import { createRoomShell, type RoomShell } from "./room-shell.js";
import { RoomView } from "./room-view.js";

export {
  GAME,
  assignment,
  analytics,
  reportPlay,
  social,
} from "./room-environment.js";
export { showLanding } from "./room-landing.js";

interface RoomFailure {
  title: string;
  text: string;
}
function showFailure(shell: RoomShell, { title, text }: RoomFailure) {
  const {
    results,
    nameEntry,
    lobby,
    overlay,
    pad,
    root,
    cardTitle,
    cardText,
    card,
  } = shell;
  nameEntry.form.hidden = lobby.hidden = overlay.hidden = pad.hidden = true;
  results.hide();
  root.dataset.screen = "card";
  root.classList.remove("fb-match");
  document.body.classList.remove("fb-controller", "fb-display");
  cardTitle.textContent = title;
  cardText.textContent = text;
  card.hidden = false;
}

function reportStatus(
  text: string,
  viewer: Viewer,
  view: RoomView,
  deadEnd: (failure: RoomFailure) => void,
) {
  const kind = trouble(text);
  if (kind === "full")
    deadEnd({
      title: "ROOM FULL",
      text: "Every seat is taken: start a room of your own.",
    });
  else if (kind === "desync")
    deadEnd({
      title: "OUT OF SYNC",
      text: "This page lost step with the room: rejoin.",
    });
  else if (kind === "fatal") deadEnd({ title: "CANNOT PLAY HERE", text });
  else {
    view.heard = { text, kind };
    // The runtime names a shared room's missing TV and says "Connected" once it is here; other news says nothing
    // of it.
    const waiting =
      kind === "display" || (!/^connected/i.test(text) && viewer.tvWaiting);
    if (waiting !== viewer.tvWaiting && view.frame) {
      viewer.tvWaiting = waiting;
      view.render(present(view.frame, viewer));
    } else {
      viewer.tvWaiting = waiting;
      view.showStatus();
    }
  }
}

/** A room, as its creator, a joiner or the shared TV, or a match against bots (`solo`), drawn by `game`'s round scene;
 * on a shared TV a seated device is a controller instead. */

export function showRoom(session: RoomRoute, options: RoomOptions): void {
  const room = prepareRoom(session, options, () => runtime);
  const {
    store,
    code,
    display,
    touch,
    viewer,
    solo,
    input,
    history,
    party,
    game,
    audio,
  } = room;
  let settings = DEFAULT_SETTINGS,
    dead = false;
  const shell = createRoomShell(
    room,
    () => settings,
    (open) => {
      if (!dead) view.onMenuChange(open);
    },
  );
  /** A dead end: the card says why, with BACK to the landing. The first one stands. */
  const deadEnd = (failure: RoomFailure) => {
    if (dead) return;
    const { playScreen, menu, roundControls } = shell;
    party?.error(failure.text);
    dead = true;
    playScreen.destroy();
    menu.close();
    menu.update({ canLobby: false, touch, spectator: true });
    roundControls.update({ round: view.shown, visible: false });
    runtime.stop();
    input.setTouchPads([]);
    audio.music(null);
    // Nothing of the round shows again: stop its loop, scene and sound hooks, drop the canvas. Phaser destroys on its
    // next frame, so a loop put to sleep for a controller wakes first.
    if (scene.stopped) game.loop.wake();
    game.destroy(true);
    showFailure(shell, failure);
  };

  const scene = createRoomScene({
    game,
    audio,
    viewer,
    runtime: () => runtime,
    dead: () => dead,
  });

  const view = new RoomView(room, shell, scene);
  const callbacks: BombersCallbacks = {
    state(next, roomSettings) {
      if (dead) return;
      room.trackConfirmed(next, roomSettings);
      view.frame = next;
      settings = roomSettings;
      view.shown = `${next.matchId}:${next.round}`;
      viewer.host = solo || next.managerId === viewer.me;
      viewer.hostPresent = solo || runtime.hostPresent;
      view.render(present(next, viewer));
      scene.start(next, view.model?.controller);
    },
    // A hidden tab draws nothing: its effects would only pile up and all play at once when it returns.
    event(event, matchId, round) {
      if (document.hidden) return;
      scene.source?.push(event, matchId, round);
      // A controller buzzes when its gunship is hit, where the phone can (Android; iOS has no vibration): once per
      // hit, for the round on screen.
      const ms = view.model?.controller ? buzz(event, view.model.follow) : 0;
      if (
        ms &&
        view.shown === `${matchId}:${round}` &&
        typeof navigator.vibrate === "function"
      )
        navigator.vibrate(ms);
    },
    status(text) {
      reportStatus(text, viewer, view, deadEnd);
    },
    ready(id) {
      viewer.me = id;
    },
    kicked: () =>
      deadEnd({
        title: "REMOVED",
        text: "The host removed you from the room.",
      }),
    ended: () =>
      deadEnd({
        title: "ROOM CLOSED",
        text: "This room has ended, or it never existed.",
      }),
  };
  const runtime = connectRoom({ store, session, code, callbacks, display });
  // `?debug` only: preview/smoke.mjs reads this page's room and whether its game draws.
  if (flags.has("debug"))
    Object.assign(window, { fuseBombers: { runtime, game } });
  bindRoomControls({
    runtime,
    input,
    menu: shell.menu,
    history,
    dead: () => dead,
  });
  runtime.start();
}
