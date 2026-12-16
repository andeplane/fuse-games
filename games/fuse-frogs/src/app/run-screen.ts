import { layoutBoard } from "../render/layout.js";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { TUNING, type FuseFrogsView, type Run } from "../game/index.js";
import { presentFrogs, type FrogsModel } from "./presenter.js";
import { resultBar, resultReport } from "./result-report.js";
import { readBest } from "./best.js";
import {
  social,
  store,
  COLORS,
  sounds,
  reducedMotion,
  coarse,
} from "./page.js";
import type { FrogRoom, RoomUI } from "./room-ui.js";
import { createChip, createTvCard } from "./run-cards.js";
import { runSounds } from "./run-sounds.js";

export class RunScreen {
  frame: FuseFrogsView | undefined;
  lastModel: FrogsModel | undefined;
  private liveShown = false;
  closed = false;
  private bestBefore: number | undefined = readBest(store);
  private readonly listen: ReturnType<typeof runSounds>;
  constructor(
    private readonly access: FrogRoom,
    private readonly ui: RoomUI,
  ) {
    this.listen = runSounds(access);
  }
  private pausable() {
    const { solo } = this.access;
    const { lastModel } = this;
    return (
      solo &&
      lastModel?.screen === "play" &&
      lastModel.live &&
      !!lastModel.own &&
      !lastModel.own.done
    );
  }
  pause() {
    const { pauseClock } = this.access;
    if (pauseClock.paused || !this.pausable()) return;
    pauseClock.pause();
    this.draw();
  }
  private showStage(model: FrogsModel) {
    const { main, stage, playScreen, measureTop } = this.ui;
    const { display } = this.access;
    main.dataset.screen = model.screen;
    main.dataset.layout = model.layout;
    stage.dataset.layout = model.layout;
    const playing = model.screen === "play";
    stage.hidden = !playing;
    const stageLive = playing && model.live && !model.result;
    if (stageLive !== this.liveShown) {
      this.liveShown = stageLive;
      measureTop();
      document.documentElement.classList.toggle("frogs-live", stageLive);
    }
    playScreen.update(stageLive && !display && model.seated);
    const phone = playScreen.mode() !== "off";
    const rect = stage.getBoundingClientRect();
    const side = phone && rect.width > rect.height;
    stage.dataset.hud = side ? "side" : "top";
    return { playing, side };
  }

  private syncCountdown(model: FrogsModel, view: FuseFrogsView) {
    const { roundControls, stage, countdown, pauseVeil } = this.ui;
    const { display, viewer, pauseClock } = this.access;
    const paused = pauseClock.paused && this.pausable();
    pauseVeil.hidden = !paused;
    stage.classList.toggle("paused", paused);
    countdown.hidden = model.countdown === 0;
    countdown.textContent = model.countdown ? String(model.countdown) : "";
    roundControls.update({
      round: view.matchId,
      visible: model.countdown > 0,
      display,
      touch: viewer.shared || coarse(),
      spectator: display || !model.seated,
    });
    return paused;
  }

  private drawBoard(model: FrogsModel, side: boolean, paused: boolean) {
    const { band, hud, board } = this.ui;
    const { display } = this.access;
    // This device's board and clock.
    const ownModel = model.own;
    board.element.hidden = display || !ownModel;
    band.hidden = display;
    if (ownModel) {
      hud.update({
        remainingMs: ownModel.remainingMs,
        capMs: TUNING.capMs,
        swarms: ownModel.swarms,
        ...(ownModel.bonus ? { bonus: ownModel.bonus } : {}),
        warn: ownModel.warn,
        reducedMotion: reducedMotion(),
        layout: side ? "side" : "top",
      });
      board.render({
        board: ownModel.run.board,
        count: ownModel.run.count,
        bits: ownModel.run.bits,
        shape: ownModel.run.shape,
        layoutSeed: ownModel.run.layoutSeed,
        interactive: model.canTap && !paused,
      });
    }
  }

  private showRunState(model: FrogsModel, playing: boolean) {
    const { veil, hud } = this.ui;
    const { display } = this.access;
    const ownModel = model.own;
    hud.element.hidden = !ownModel;
    veil.hidden = !ownModel?.done || !!model.result;
    veil.textContent = ownModel?.done
      ? `TIME! ${ownModel.swarms} ${ownModel.swarms === 1 ? "SWARM" : "SWARMS"}`
      : "";
    if (!ownModel && !display && playing && !model.result) {
      veil.hidden = false;
      veil.textContent = "WATCHING: you join the next run";
    }
  }

  private showOthers(model: FrogsModel) {
    const { chips, chipViews } = this.ui;
    // Everybody else, as chips; the controller phone shows its own board alone.
    const showChips = model.layout === "room" || model.layout === "watch";
    chips.hidden = !showChips || model.others.length === 0;
    if (showChips) {
      for (const [id, chip] of chipViews)
        if (!model.others.some((other) => other.id === id)) {
          chip.element.remove();
          chipViews.delete(id);
        }
      for (const other of model.others) {
        let chip = chipViews.get(other.id);
        if (!chip) {
          chip = createChip();
          chipViews.set(other.id, chip);
        }
        chips.append(chip.element);
        chip.update(other);
      }
    }
  }

  private showTvBoards(model: FrogsModel) {
    const { tv, tvCards } = this.ui;
    const { display } = this.access;
    // The Shared TV: every board, small.
    tv.hidden = !display;
    if (display) {
      for (const [id, card] of tvCards)
        if (!model.boards.some((entry) => entry.id === id)) {
          card.board.destroy();
          card.element.remove();
          tvCards.delete(id);
        }
      tv.dataset.count = String(model.boards.length);
      for (const entry of model.boards) {
        let card = tvCards.get(entry.id);
        if (!card) {
          card = createTvCard();
          tvCards.set(entry.id, card);
          tv.append(card.element);
          card.board.resize();
        }
        card.update(entry);
      }
    }
  }

  draw() {
    const { liveResults } = this.ui;
    const access = this.access;
    const { display, viewer, best, solo } = this.access;
    if (this.closed) return;
    if (!this.frame) return;
    const view = this.frame;
    const own: Run | undefined = display
      ? undefined
      : access.runtime.ownRun(view);
    if (solo && view.phase === "over") {
      const mine = view.players.find((player) => player.id === viewer.me);
      this.bestBefore = best.settle(view.matchId, mine?.swarms ?? 0);
    }
    const model = presentFrogs(
      view,
      viewer,
      own,
      access.runtime.gameMs(),
      solo ? this.bestBefore : undefined,
    );
    this.lastModel = model;
    this.listen(model, view.matchId);
    const { playing, side } = this.showStage(model);
    const paused = this.syncCountdown(model, view);
    this.drawBoard(model, side, paused);
    this.showRunState(model, playing);
    this.showOthers(model);
    this.showTvBoards(model);
    // The result.
    liveResults.render(model.result, {
      friends: social.friends,
      report: (result, friend) =>
        resultReport(result, {
          color: (slot) => COLORS[slot % COLORS.length]!,
          friend,
        }),
      bar: resultBar,
    });
  }

  start() {
    const { resume, menu, stage, board, tvCards } = this.ui;
    const { pauseClock } = this.access;
    const access = this.access;
    resume.onclick = () => {
      if (menu.isOpen()) menu.close();
      pauseClock.resume();
      this.draw();
      stage.focus({ preventScroll: true });
    };
    const loop = () => {
      if (this.closed) return;
      if (this.frame && this.frame.phase !== "lobby") this.draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    window.addEventListener("resize", () => {
      board.resize();
      for (const card of tvCards.values()) card.board.resize();
    });

    // ---- taps ----
    board.onTap((boardIndex, frog) => {
      if (
        !this.lastModel?.canTap ||
        pauseClock.paused ||
        menu.isOpen() ||
        this.ui.topOpen ||
        playtestInputBlocked(document)
      )
        return;
      if (access.runtime.tap(boardIndex, frog)) {
        sounds.flip();
        this.draw();
      }
    });
  }
}

export function installProbe(access: FrogRoom, ui: RoomUI, screen: RunScreen) {
  const { pauseClock } = access;
  const { board } = ui;
  // For smokes and debugging: this device's predicted run and where its frogs are on screen.
  Object.assign(window, {
    __fuseFrogs: {
      phase: () => screen.frame?.phase,
      ownRun: () =>
        screen.frame ? access.runtime.ownRun(screen.frame) : undefined,
      paused: () => pauseClock.paused,
      remainingMs: () => screen.lastModel?.own?.remainingMs,
      frogs(): { x: number; y: number; r: number; cyan: boolean }[] {
        const run = screen.frame
          ? access.runtime.ownRun(screen.frame)
          : undefined;
        if (!run) return [];
        const box = board.element.getBoundingClientRect();
        return layoutBoard({
          count: run.count,
          shape: run.shape,
          layoutSeed: run.layoutSeed,
          width: Math.round(board.element.clientWidth),
          height: Math.round(board.element.clientHeight),
        }).frogs.map((frog, index) => ({
          x: box.left + frog.x,
          y: box.top + frog.y,
          r: frog.r,
          cyan: ((run.bits >> index) & 1) === 1,
        }));
      },
    },
  });
}
