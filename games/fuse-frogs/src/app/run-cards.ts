import { el } from "fuse-ui";
import { TUNING } from "../game/index.js";
import { createBoardView } from "../render/board.js";
import { createHud } from "../render/hud.js";
import { type BoardModel } from "./presenter.js";
import { COLORS, reducedMotion } from "./page.js";

/** A player's chip in a room: name, swarms and a small time bar. */
export function createChip() {
  const element = el("article", "", "frogs-chip"),
    name = el("strong", "", "frogs-chip-name"),
    swarms = el("b", "", "frogs-chip-swarms"),
    bar = el("span", "", "frogs-chip-bar"),
    fill = el("i");
  bar.append(fill);
  element.append(name, swarms, bar);
  return {
    element,
    update(model: BoardModel) {
      element.style.setProperty(
        "--frogs-seat",
        COLORS[model.slot % COLORS.length]!,
      );
      element.classList.toggle("you", model.you);
      element.classList.toggle("done", model.done);
      element.classList.toggle("warn", model.warn);
      element.classList.toggle("away", model.away);
      name.textContent = model.label;
      swarms.textContent = String(model.swarms);
      swarms.setAttribute("aria-label", `${model.swarms} swarms`);
      fill.style.width = `${(model.fill * 100).toFixed(1)}%`;
    },
  };
}

/** One player's card on the Shared TV: name, their clock and their board, small. */
export function createTvCard() {
  const element = el("article", "", "frogs-tv-card"),
    name = el("strong", "", "frogs-tv-name"),
    hud = createHud(),
    board = createBoardView({ reducedMotion, now: () => performance.now() });
  board.element.classList.add("frogs-tv-board");
  element.append(name, hud.element, board.element);
  return {
    element,
    board,
    update(model: BoardModel) {
      element.style.setProperty(
        "--frogs-seat",
        COLORS[model.slot % COLORS.length]!,
      );
      element.classList.toggle("done", model.done);
      name.textContent = model.label;
      hud.update({
        remainingMs: model.remainingMs,
        capMs: TUNING.capMs,
        swarms: model.swarms,
        ...(model.bonus ? { bonus: model.bonus } : {}),
        warn: model.warn,
        reducedMotion: reducedMotion(),
        layout: "top",
      });
      board.render({
        board: model.run.board,
        count: model.run.count,
        bits: model.run.bits,
        shape: model.run.shape,
        layoutSeed: model.run.layoutSeed,
        interactive: false,
        small: true,
      });
    },
  };
}
