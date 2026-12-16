import { button, el } from "fuse-ui";
import { type BotLevel, type Format, type Scoring } from "../engine/index.js";
import { BOT_CHOICES, MODE_CHOICES, SCORING_CHOICES } from "./presenter.js";

export const GUIDE = {
  controls: [
    { keys: "A D / ← →", action: "Run" },
    { keys: "W / ↑ / SPACE", action: "Jump: hold it to jump the highest" },
    { keys: "GAMEPAD", action: "Stick or d-pad runs, any face button jumps" },
  ],
  touchControls: [
    { keys: "LEFT PAD", action: "Slide your thumb left or right to run" },
    { keys: "JUMP", action: "Jump: hold it to jump the highest" },
  ],
  goal: "Bounce the ball over the net and keep it off your sand. Your team can touch the ball three times per return. A fourth touch is a fault.",
} as const;

export const QUICK_GUIDE = {
  controls: [
    { keys: "A D / ← →", action: "Run" },
    { keys: "W / ↑ / SPACE", action: "Jump" },
  ],
  touchControls: [
    { keys: "LEFT PAD", action: "Slide to run" },
    { keys: "JUMP", action: "Jump" },
  ],
  goal: "Keep the ball off your sand. Three touches at most.",
} as const;

/** The two scoring rules as cards; `onPick` hears a choice, `update` shows the room's. */
export function createScoringPicker(onPick: (id: Scoring) => void) {
  const element = el("div", "", "fv-choices");
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", "Scoring");
  const buttons = new Map<Scoring, HTMLButtonElement>();
  for (const choice of SCORING_CHOICES) {
    const node = button("", "fv-choice");
    node.dataset.scoring = choice.id;
    node.append(el("strong", choice.title), el("small", choice.blurb));
    node.onclick = () => onPick(choice.id);
    buttons.set(choice.id, node);
    element.append(node);
  }
  return {
    element,
    update(selected: Scoring, editable: boolean) {
      for (const [id, node] of buttons) {
        node.setAttribute("aria-pressed", String(id === selected));
        node.disabled = !editable && id !== selected;
        node.classList.toggle("fv-locked", !editable);
      }
    },
  };
}

/** The formats, as four small buttons. */
export function createModePicker(onPick: (format: Format) => void) {
  const element = el("div", "", "fv-levels fv-modes");
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", "Players");
  const buttons = MODE_CHOICES.map((choice) => {
    const node = button(choice.title, "fv-level fv-mode");
    node.dataset.format = choice.format;
    node.onclick = () => onPick(choice.format);
    element.append(node);
    return node;
  });
  return {
    element,
    update(format: Format, editable: boolean) {
      buttons.forEach((node, index) => {
        const mine = MODE_CHOICES[index]!.format === format;
        node.setAttribute("aria-pressed", String(mine));
        node.disabled = !editable && !mine;
      });
    },
  };
}

/** The bot's level as three small buttons. */
export function createBotPicker(onPick: (level: BotLevel) => void) {
  const element = el("div", "", "fv-levels");
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", "Bot level");
  const buttons = BOT_CHOICES.map((choice) => {
    const node = button(choice.title, "fv-level");
    node.dataset.level = String(choice.level);
    node.onclick = () => onPick(choice.level);
    element.append(node);
    return node;
  });
  return {
    element,
    update(selected: BotLevel, editable: boolean) {
      buttons.forEach((node, level) => {
        node.setAttribute("aria-pressed", String(level === selected));
        node.disabled = !editable && level !== selected;
      });
    },
  };
}
