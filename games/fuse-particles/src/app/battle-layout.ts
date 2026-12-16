import type { BattleState } from "../game/simulation.js";
import { TILE } from "./battle-terrain.js";
import type { Turn } from "./map-turn.js";

type Surface = {
  canvas: HTMLCanvasElement;
  stage: HTMLElement;
  hud: HTMLElement;
  element: HTMLElement;
};
function setRatio(
  { canvas, element }: Surface,
  battle: BattleState,
  turn: Turn,
) {
  const turned = turn !== "none";
  const ratio = turned
    ? `${battle.rows} / ${battle.cols}`
    : `${battle.cols} / ${battle.rows}`;
  const shape = battle.cols === battle.rows ? "square" : "wide";
  if (canvas.style.aspectRatio !== ratio) {
    canvas.style.aspectRatio = ratio;
    element.style.setProperty(
      "--fp-ratio",
      String(turned ? battle.rows / battle.cols : battle.cols / battle.rows),
    );
  }
  if (element.dataset.shape !== shape) element.dataset.shape = shape;
  if (element.dataset.turn !== turn) element.dataset.turn = turn;
}
export type FieldLayout = ReturnType<typeof layoutField>;
export function layoutField(
  surface: Surface,
  battle: BattleState,
  turn: Turn,
  phone: MediaQueryList | undefined,
  commandPanel: HTMLElement | undefined,
) {
  const { canvas, stage, hud } = surface;
  const turned = turn !== "none";
  const width = battle.cols * TILE;
  const height = battle.rows * TILE;
  setRatio(surface, battle, turn);
  const dpr = Math.min(2, globalThis.devicePixelRatio ?? 1);
  // Across the screen the canvas shows the map's width, or its height when the map is on its side.
  const across = turned ? height : width;
  const along = turned ? width : height;
  const expanded = Boolean(
    phone?.matches && stage.clientWidth && stage.clientHeight,
  );
  let fieldWidth = canvas.clientWidth || across / 4;
  let fieldHeight = (fieldWidth * along) / across;
  let offsetX = 0;
  let offsetY = 0;
  const canvasWidth = expanded ? stage.clientWidth : fieldWidth;
  const canvasHeight = expanded ? stage.clientHeight : fieldHeight;
  if (expanded) {
    const reserved =
      commandPanel && !commandPanel.hidden ? commandPanel : undefined;
    const stageRect = stage.getBoundingClientRect();
    const panel = reserved?.getBoundingClientRect();
    const sidePanel = panel && panel.width < stageRect.width / 2;
    const safeWidth = sidePanel ? panel.left - stageRect.left : canvasWidth;
    const hudHeight = hud.offsetHeight;
    const safeHeight =
      (panel && !sidePanel ? panel.top - stageRect.top : canvasHeight) -
      hudHeight;
    fieldWidth = Math.max(
      1,
      Math.min(safeWidth, (safeHeight * across) / along),
    );
    fieldHeight = (fieldWidth * along) / across;
    offsetX = (safeWidth - fieldWidth) / 2;
    offsetY = hudHeight + (safeHeight - fieldHeight) / 2;
  }
  const battlefield = {
    x: offsetX / canvasWidth,
    y: offsetY / canvasHeight,
    width: fieldWidth / canvasWidth,
    height: fieldHeight / canvasHeight,
  };
  const pixels = Math.max(2, Math.round(canvasWidth * dpr));
  const pixelHeight = Math.max(1, Math.round(canvasHeight * dpr));
  const scale = (fieldWidth * dpr) / across;
  const terrainPixels = Math.max(1, Math.min(width, Math.round(width * scale)));
  return {
    width,
    height,
    pixels,
    pixelHeight,
    scale,
    terrainPixels,
    battlefield,
    expanded,
    offsetX,
    offsetY,
    dpr,
    fieldWidth,
    fieldHeight,
  };
}
