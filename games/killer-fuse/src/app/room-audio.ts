import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { createTopBar } from "fuse-ui";
import { Music, browserMusicDeps } from "./music.js";
import type { GameRoom } from "./room.js";
import { soundChoices, preferences, forcedMute } from "./preferences.js";
import { MUSIC_URL, store, MUTED } from "./page-services.js";
import { header } from "./page-bar.js";

export function createRoomAudio(game: GameRoom) {
  const lobbySince = performance.now(),
    tipShown = "";
  let { muted, effectsOn } = soundChoices();
  const music = new Music(browserMusicDeps(MUSIC_URL), {
    muted: true,
    on: false,
  });
  /** The effects are hushed by the master switch too; the arena's own bed stops once a music file plays. */
  const effectsMuted = () => muted || !effectsOn;
  /** Pushes the current choices to the music and, when there is an arena, to it as well. */
  const applySound = () => {
    music.setMuted(true);
    music.setOn(false);
    if (game.match.model)
      game.layout.driver.update({
        names: game.match.model.arena.names,
        localSlot: game.match.model.arena.localSlot,
        muted: effectsMuted(),
        highlight: performance.now() < game.match.highlightEnd,
        bed: false,
      });
  };
  // Until a room says otherwise — the landing page, the lobby — the lobby track is the one that belongs.
  music.want("lobby");
  // The room's code is on its invitation, and in the lobby its state is at the lobby's foot: the bar holds the
  // state only while a match is on.
  const top = header([game.menu.live.element, game.menu.actions.element]);
  createTopBar({
    element: top,
    playerOptions: () =>
      preferences((on) => {
        effectsOn = on;
        applySound();
      }),
    sound: {
      forcedMute,
      enabled: () => !muted,
      setEnabled: (on) => {
        if (forcedMute) return;
        muted = !on;
        store.setItem(MUTED, muted ? "1" : "0");
        applySound();
      },
    },
    onOpenChange: (open) => {
      if (open) {
        game.input.keyboard.clear();
        game.input.pads.release();
        game.input.controls.release();
      }
    },
  });
  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));
  return { top, music, lobbySince, tipShown, effectsMuted, modalOpen };
}
