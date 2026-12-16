import type { SongRoom } from "./room-screen.js";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { el } from "fuse-ui";
import { COLUMNS } from "../engine/index.js";
import { COLUMN_ACTIONS } from "./prefs.js";
import { createLatencyProbe } from "./latency.js";
import { createFrameLead } from "./frame-lead.js";
import type { TimingLab } from "./timing-lab.js";
import { createSongClock } from "./song-clock.js";
import { audio, prefs, pairedClock } from "./page-services.js";

const KEY_DOWN = true;
const KEY_UP = false;
const EVENT_WINDOW_MS = 500;

export class RoomPads {
  private readonly roomApp: SongRoom;
  // ---- keys and pads: every one is stamped with the song time this device heard it at ----
  /** What holds each column down right now: key codes and pads. */
  private readonly held: Set<string>[];

  readonly songClock;

  readonly probe;

  readonly frameLead;
  /** The timing panel beside the game, on a `?debugtiming` page once its code has arrived. */
  lab: TimingLab | undefined;
  labGone;

  readonly touch;

  readonly controllerPads;
  constructor(roomApp: SongRoom) {
    this.roomApp = roomApp;
    this.held = Array.from({ length: COLUMNS }, () => new Set<string>());
    this.songClock = createSongClock({
      now: () => performance.now(),
      audio: () => audio.clock(),
      extraLatencyMs: () => prefs.audioMs,
      pairing: () => pairedClock,
    });
    this.probe = createLatencyProbe();
    this.frameLead = createFrameLead();
    this.labGone = false;
    this.touch = this.pads("fm-touch");
    this.controllerPads = this.pads("fm-controller-pads");

    roomApp.page.letGoAll = () => {
      for (const set of this.held) set.clear();
      for (const node of document.querySelectorAll(".fm-pad.held"))
        node.classList.remove("held");
      roomApp.runtime.letGo(this.inputTime(0).ms);
    };

    roomApp.stage.element.append(
      roomApp.stage.screen,
      roomApp.stage.note,
      this.touch.row,
    );
  }
  /** A browser's stamp is used when it is one: not zero, and within half a second of now. */
  private readonly inputTime = (at: number) => {
    const now = performance.now();
    const used = at > 0 && Math.abs(at - now) < EVENT_WINDOW_MS;
    const ms = this.songClock.songMs(used ? at : now) - prefs.offsetMs;
    return { now, ms, used };
  };

  readonly press = (column: number, source: string, at: number) => {
    if (
      this.roomApp.page.pauseClock.paused ||
      this.roomApp.stage.playMenu.isOpen
    )
      return;
    const { now, ms, used } = this.inputTime(at);
    this.probe.press(source.startsWith("fm-") ? "touch" : "key", at, now, used);
    // A second finger on a column that is already down is a new step: up and down again at the same instant.
    if (this.held[column]!.size) this.roomApp.runtime.key(column, KEY_UP, ms);
    this.held[column]!.add(source);
    const logged = this.roomApp.runtime.key(column, KEY_DOWN, ms);
    this.lab?.press({
      source: source.startsWith("fm-") ? "touch" : "key",
      column,
      stamp: at,
      handled: now,
      used,
      songMs: ms,
      ...(logged && this.roomApp.runtime.lastSlackMs !== undefined
        ? { slackMs: this.roomApp.runtime.lastSlackMs }
        : {}),
    });
  };

  readonly lift = (column: number, source: string, at: number) => {
    if (!this.held[column]!.delete(source) || this.held[column]!.size) return;
    this.roomApp.runtime.key(column, KEY_UP, this.inputTime(at).ms);
  };

  readonly throwItem = (at: number) => {
    if (
      !this.roomApp.page.pauseClock.paused &&
      !this.roomApp.stage.playMenu.isOpen
    )
      this.roomApp.runtime.useItem(this.inputTime(at).ms);
  };

  private readonly pads = (className: string) => {
    const row = el("div", "", className);
    COLUMN_ACTIONS.forEach((_, column) => {
      // A drawn arrow: the arrow characters come from different fonts on a phone and do not match.
      const node = el("div", "", `fm-pad fm-pad-${column}`);
      node.append(el("span", "", "fm-pad-arrow"));
      node.setAttribute("role", "button");
      node.setAttribute("aria-label", `${COLUMN_ACTIONS[column]} arrow`);
      node.addEventListener("contextmenu", (event) => event.preventDefault());
      node.addEventListener("pointerdown", (event) => {
        if (playtestInputBlocked(document)) return;
        event.preventDefault();
        node.setPointerCapture(event.pointerId);
        node.classList.add("held");
        this.press(
          column,
          `${className}:${column}:${event.pointerId}`,
          event.timeStamp,
        );
      });
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
        node.addEventListener(type, (event) => {
          const id = (event as PointerEvent).pointerId;
          this.lift(column, `${className}:${column}:${id}`, event.timeStamp);
          if (!this.held[column]!.size) node.classList.remove("held");
        });
      row.append(node);
    });
    const item = el("div", "ITEM", "fm-pad fm-pad-item");
    item.setAttribute("role", "button");
    item.setAttribute("aria-label", "Throw your power-up");
    item.addEventListener("contextmenu", (event) => event.preventDefault());
    item.addEventListener("pointerdown", (event) => {
      if (playtestInputBlocked(document)) return;
      event.preventDefault();
      this.throwItem(event.timeStamp);
    });
    row.append(item);
    return { row, item };
  };
}
