import { HEROES, type Model } from "./presenter.js";
import { setText } from "./page-services.js";
import { DPad, directionName, padButtons, releasePads } from "./pad.js";
import type { RoomPage } from "./room-page.js";
import type { createRoomBar } from "./room-bar.js";
import type { createStage } from "./room-stage.js";
import { localPoint, createControllerRow, el } from "fuse-ui";

function showIdentity(
  identity: NonNullable<Model["controller"]>,
  {
    controller,
    controllerName,
    controllerBadge,
    controllerHero,
  }: {
    controller: HTMLElement;
    controllerName: HTMLElement;
    controllerBadge: HTMLElement;
    controllerHero: HTMLElement;
  },
) {
  controller.style.setProperty("--c", identity.color);
  setText(controllerName, identity.title);
  const shownHero = identity.hero;
  setText(controllerBadge, shownHero ? HEROES[shownHero].name[0]! : "?");
  setText(controllerHero, shownHero ? HEROES[shownHero].name : "");
  controllerBadge.style.setProperty(
    "--hero",
    shownHero ? HEROES[shownHero].color : "",
  );
}
export function createPads(
  page: RoomPage,
  bar: ReturnType<typeof createRoomBar>,
  board: ReturnType<typeof createStage>,
) {
  const { controls } = page;
  const { menu, modalOpen } = bar;
  const { screen, canvas, card, stage, note } = board;
  // The pads: an 8-way d-pad a thumb slides on, and ATTACK, JUMP and MAGIC. One set, over the game's corners on a
  // touch screen whose hero fights, or filling a shared screen's phone (`placePads`).
  const dpadPad = el("div", "", "fa-dpad"),
    touch = el("div", "", "fa-touch");
  dpadPad.setAttribute("role", "group");
  dpadPad.setAttribute(
    "aria-label",
    "Move: slide to steer, double-tap left or right to run",
  );
  for (const side of ["up", "down", "left", "right"])
    dpadPad.append(el("i", "", `fa-dpad-${side}`));
  const dpad = new DPad(
    dpadPad,
    (bits) => {
      if ((menu.isOpen() || modalOpen()) && bits !== 0) return;
      controls.hold("dpad", bits);
      dpadPad.dataset.dir = directionName(bits);
    },
    undefined,
    // An upright phone draws the stage turned: the thumb is placed along the pad's own axes.
    (x, y) => localPoint(dpadPad, x, y),
  );
  // A lift that lands off the pad (a thumb that slid off, a pad that moved) still ends its press.
  for (const type of ["pointerup", "pointercancel"] as const)
    window.addEventListener(type, (event) => dpad.lift(event.pointerId));
  const fightPads = createControllerRow({
    buttons: padButtons((source, bits) => {
      if (!menu.isOpen() && !modalOpen()) controls.hold(source, bits);
    }),
    className: "fui-controller fa-buttons",
  }).element;
  touch.append(dpadPad, fightPads);
  screen.append(canvas, touch, card);
  stage.append(screen, note);

  // A shared screen's phone: its seat in the seat's colour, then the d-pad, the stage flow's card and the buttons.
  const controller = el("section", "", "fa-controller"),
    controllerHead = el("header", "", "fa-controller-head"),
    controllerBadge = el("span", "", "fa-badge"),
    controllerName = el("b"),
    controllerHero = el("span"),
    controllerBody = el("div", "", "fa-controller-body"),
    controllerCenter = el("div", "", "fa-controller-center"),
    controllerNote = el("p", "", "fa-controller-note");
  controllerHead.append(controllerBadge, controllerName, controllerHero);
  controllerCenter.append(controllerNote);
  controller.append(controllerHead, controllerBody);
  // The pads let go of everything they hold when they move (the d-pad's thumb and every button), whether or not the
  // browser tells the pad in its new place that the thumb lifts. Hiding them is the phone layout's `clearControls`.
  const letGoPads = () =>
    releasePads(dpad, (source, bits) => controls.hold(source, bits));
  const placePads = (onController: boolean) => {
    if (dpadPad.parentElement === (onController ? controllerBody : touch))
      return;
    letGoPads();
    if (onController)
      controllerBody.append(dpadPad, controllerCenter, fightPads);
    else touch.append(dpadPad, fightPads);
  };

  function showController(next: Model) {
    controller.hidden = next.screen !== "controller";
    if (next.controller)
      showIdentity(next.controller, {
        controller,
        controllerName,
        controllerBadge,
        controllerHero,
      });
  }
  return {
    touch,
    controller,
    controllerNote,
    showController,
    controllerCenter,
    placePads,
    letGoPads,
  };
}
