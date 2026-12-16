import { el } from "fuse-ui";
import { RULES, createRulePanel, type Rule } from "../render/illustrations.js";
import { pictureCanvas, animations } from "./animation.js";
import { make, onScreen } from "./page-services.js";

const RULE_TEXT: Record<Rule, [string, string]> = {
  steer: ["STEER", "The train drives itself. Steer left or right."],
  collect: ["COLLECT", "Drive over loose carts. They couple on at the back."],
  steal: [
    "STEAL",
    "Cross a rival's tail: every wagon behind the hit breaks loose.",
  ],
  deliver: [
    "DELIVER",
    "Drive into a dock. Every wagon you pull scores a point.",
  ],
};

/** The illustrated rules: four animated panels and the one line that decides the round. */
export function howToPlay(): HTMLElement {
  const section = el("section", "", "ff-howto");
  const grid = el("div", "", "ff-howto-grid");
  RULES.forEach((rule, index) => {
    const card = el("article", "", "ff-rule");
    const { canvas, g, ratio } = pictureCanvas(240, 120, "ff-rule-canvas");
    const panel = createRulePanel(g, make, rule);
    const [title, body] = RULE_TEXT[rule];
    const head = el("header", "", "ff-rule-head");
    head.append(el("b", String(index + 1), "ff-rule-number"), el("h3", title));
    card.append(head, el("p", body), canvas);
    grid.append(card);
    const shown = onScreen(canvas);
    animations.add((now) => {
      if (!shown() || canvas.offsetParent === null) return;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      panel.draw(now);
    });
  });
  section.append(
    grid,
    el(
      "p",
      "🏆 MOST DELIVERED WAGONS WINS · 1–5 DRIVERS · BOTS FILL THE DEPOT",
      "ff-howto-foot",
    ),
  );
  return section;
}

export function keyHelp(): HTMLElement {
  const list = el("dl", "", "ff-keys");
  for (const [keysText, what] of [
    ["A / ←", "Steer left"],
    ["D / →", "Steer right"],
    ["TOUCH", "Hold the big ◀ ▶ buttons"],
  ])
    list.append(el("dt", keysText), el("dd", what));
  return list;
}
