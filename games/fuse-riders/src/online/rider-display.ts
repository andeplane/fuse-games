import type { RiderApp } from "./rider-app.js";
import { presentFrames } from "../render/time/present.js";
import type { WorldView } from "../engine/view.js";
import { describeClip } from "../client/replay.js";
import { installRoomLifecycle } from "fuse-network-fe";
/** The blurred scene behind the lobby and results redraws at 10 fps. */
const CONTROL_RESEND_MS = 50;
const LIVE_PLAY = false;
const BACKDROP_FRAME_MS = 100;
export class RiderDisplay {
  private readonly riderApp: RiderApp;

  constructor(riderApp: RiderApp) {
    this.riderApp = riderApp;
  }
  start() {
    this.riderApp.layout.showScreen(this.riderApp.layout.screen);
    // A phone booting a room is already on the lobby screen (#134): the header takes its lobby shape before the first snapshot.
    window.addEventListener("blur", this.riderApp.input.clearControls);

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.riderApp.input.clearControls();
    });

    for (const modal of [
      ...this.riderApp.dialogs.dialogElements,
      this.riderApp.menu.roomAccount.dialog,
      this.riderApp.menu.topBarDialog,
    ])
      modal.addEventListener("focusin", this.riderApp.input.clearControls);

    document.addEventListener("focusin", () => {
      if (
        document.activeElement?.closest(
          'input,textarea,select,[contenteditable]:not([contenteditable="false"])',
        )
      )
        this.riderApp.input.clearControls();
    });
    // Opening any dialog lets go of held controls: ours say so through the registry, the account panel's through its `open`.
    this.riderApp.lobby.dialogs.onChange((open) => {
      if (open !== undefined) this.riderApp.input.clearControls();
    });

    new MutationObserver(() => {
      if (
        this.riderApp.menu.roomAccount.dialog.open ||
        this.riderApp.menu.topBarDialog.open
      )
        this.riderApp.input.clearControls();
    }).observe(this.riderApp.menu.roomAccount.dialog, {
      attributes: true,
      attributeFilter: ["open"],
    });

    window.addEventListener("pagehide", this.riderApp.input.clearControls);

    setInterval(() => {
      if (this.riderApp.session.joined && !this.riderApp.session.roomEnded)
        this.riderApp.input.inputState.resend();
      this.riderApp.arena.audio.director.update();
    }, CONTROL_RESEND_MS);

    this.riderApp.network.runtime.start();

    this.riderApp.session.roomMetrics.start({
      runtime: this.riderApp.network.runtime,
      statsPanel: this.riderApp.network.statsPanel,
      solo: this.riderApp.page.solo,
      app: this.riderApp.page.app,
      telemetry: this.riderApp.session.telemetry,
    });
    this.startDrawing();
  }

  private finishReplay() {
    this.riderApp.arena.replayKey = "";
    if (this.riderApp.arena.reopenRecap) {
      this.riderApp.arena.reopenRecap = false;
      if (this.riderApp.session.snapshot?.phase === "matchOver")
        this.riderApp.menu.openRecap();
    }
  }
  // `id` marks the local rider in the arena (the YOU ring); every render path passes it as the last argument, replays included.
  /** A running replay takes over the arena: its clip renders under a scope of its own, the overlay dresses it, and live play returns on `done`. */
  private replayFrame(now: number, predicted: WorldView | undefined): boolean {
    const update = this.riderApp.arena.replay.frame(now);
    if (!update) return false;
    // The arena left the screen under a replay (MAIN MENU, a controller-only seat): take the dressing down and forget the clip.
    if (this.riderApp.layout.screen.arenaHidden) {
      this.riderApp.arena.replay.cancel();
      this.riderApp.arena.replay.frame(now);
      this.riderApp.arena.replayOverlay.stop(this.riderApp.arena.canvas);
      this.riderApp.page.app.classList.remove("replaying");
      this.riderApp.arena.replayKey = "";
      this.riderApp.arena.reopenRecap = false;
      return false;
    }
    if (update.clip.key !== this.riderApp.arena.replayKey) {
      this.riderApp.arena.replayKey = update.clip.key;
      const { card, color } = describeClip(update.clip);
      this.riderApp.arena.replayOverlay.start(card, color);
    }
    this.riderApp.page.app.classList.toggle(
      "replaying",
      update.stage !== "hold" && update.stage !== "done",
    );
    for (const cue of update.cues)
      this.riderApp.arena.audio.director.replayCue(cue);
    const shown = update.snapshot ?? predicted;
    if (shown) {
      this.riderApp.arena.presentation.render(
        shown,
        now,
        this.riderApp.arena.theme,
        update.snapshot
          ? `${this.riderApp.arena.renderScope}:replay:${update.clip.key}`
          : this.riderApp.arena.renderScope,
        this.riderApp.session.id,
        update.snapshot !== undefined,
      );
      this.riderApp.arena.replayOverlay.update(
        update,
        this.riderApp.arena.canvas,
        {
          width: shown.width,
          height: shown.height,
        },
      );
    }
    if (update.stage === "done") this.finishReplay();
    return true;
  }

  private readonly frame = () => {
    this.riderApp.input.pollGamepads();
    const now = performance.now();
    this.riderApp.session.roomMetrics.noteFrame(now);
    const frames = this.riderApp.network.runtime.presentation();
    const predicted = frames && presentFrames(frames);
    if (this.replayFrame(now, predicted)) {
      this.riderApp.session.reconciler.reset();
      requestAnimationFrame(this.frame);
      return;
    }
    this.drawLive(now, predicted, frames);
    requestAnimationFrame(this.frame);
  };

  private startDrawing() {
    requestAnimationFrame(this.frame);

    installRoomLifecycle(window, {
      stop: () => this.riderApp.network.runtime.stop(),
      destroy: () => {
        this.riderApp.input.stopPlaytestInput();
        this.riderApp.arena.presentation.destroy();
      },
      reload: () => location.reload(),
    });
  }

  private drawLive(
    now: number,
    predicted: WorldView | undefined,
    frames: ReturnType<RiderApp["network"]["runtime"]["presentation"]>,
  ) {
    // Behind the lobby and results the scene is blurred and dimmed, so ten frames a second are enough. This saves power
    // on lobby screens and load on crowded CI runners. It is not a startup fix: the TV draws nothing until Phaser is
    // ready, and the shared-room smoke passes without it in default headless Chromium (#333's controller fix is what counts).
    const backdrop = this.riderApp.layout.screen.sceneBackground;
    if (
      predicted &&
      !this.riderApp.layout.screen.arenaHidden &&
      !(
        backdrop &&
        now - this.riderApp.session.lastBackdropRender < BACKDROP_FRAME_MS
      )
    ) {
      if (backdrop) this.riderApp.session.lastBackdropRender = now;
      const riderPoses = this.riderApp.session.reconciler.sample(
        predicted,
        now,
        this.riderApp.arena.renderScope,
        frames!.revision,
        this.riderApp.session.id,
      );
      this.riderApp.arena.presentation.render(
        predicted,
        now,
        this.riderApp.arena.theme,
        this.riderApp.arena.renderScope,
        this.riderApp.session.id,
        LIVE_PLAY,
        riderPoses,
      );
      if (this.riderApp.session.benchmark) {
        const p = predicted.players.find(
          (p) => p.id === this.riderApp.session.id,
        );
        this.riderApp.session.sample({
          kind: "prediction",
          matchId: frames!.newer.matchId,
          round: predicted.round,
          phase: predicted.phase,
          renderAt: now,
          tick: predicted.tick,
          inputSeq: this.riderApp.session.benchmarkInput?.seq,
          inputAt: this.riderApp.session.benchmarkInput?.at,
          pose: p ? { x: p.x, y: p.y, angle: p.angle } : undefined,
          players: predicted.players.map((player) => {
            const shown = riderPoses.get(player.id)!;
            return {
              id: player.id,
              alive: player.alive,
              canonical: { x: player.x, y: player.y, angle: player.angle },
              shown: { x: shown.x, y: shown.y, angle: shown.angle },
              heldMotion: this.riderApp.network.runtime.heldControls(player.id),
            };
          }),
        });
        this.riderApp.session.benchmarkInput = undefined;
      }
    }
  }
}
