import { isCircle, type MapDef } from "../engine/index.js";
import { GADGET, PORTAL, TEAM, TEAM_LIGHT } from "../render/palette.js";
import { guarded, solidCopies } from "../render/scene.js";

const SVG = "http://www.w3.org/2000/svg";
type AddShape = (
  tag: string,
  attributes: Record<string, string | number>,
) => void;

function drawTerrain(map: MapDef, add: AddShape) {
  for (const cloud of map.clouds)
    add("circle", { cx: cloud.x, cy: cloud.y, r: cloud.r, class: "cloud" });
  for (const solid of map.solids)
    // A solid past the edge of a wrapping axis shows again at the start of it, as the scene draws it.
    for (const copy of solidCopies(map, solid))
      add("rect", {
        x: copy.x,
        y: copy.y,
        width: copy.w,
        height: copy.h,
        class: "solid",
      });
}

function drawGoals(map: MapDef, add: AddShape) {
  for (const goal of map.goals)
    if (isCircle(goal))
      add("circle", {
        cx: goal.x,
        cy: goal.y,
        r: goal.r,
        fill: TEAM[goal.team],
      });
    else
      add("rect", {
        x: goal.x,
        y: goal.y,
        width: goal.w,
        height: goal.h,
        fill: TEAM[goal.team],
      });
}

function drawBarriers(map: MapDef, add: AddShape) {
  // The gadgets, as the scene colours them: a field in the colour of the goal it guards, a gate in amber, a bumper
  // as a ring, a portal pair in its own hue.
  for (const barrier of map.barriers)
    for (const copy of solidCopies(map, barrier)) {
      const team = barrier.kind === "field" ? guarded(map, barrier) : -1;
      add("rect", {
        x: copy.x - (copy.h >= copy.w ? 2 : 0),
        y: copy.y - (copy.h >= copy.w ? 0 : 2),
        width: copy.w + (copy.h >= copy.w ? 4 : 0),
        height: copy.h + (copy.h >= copy.w ? 0 : 4),
        fill: team === -1 ? GADGET : TEAM_LIGHT[team],
      });
    }
}

function drawPlatforms(map: MapDef, add: AddShape) {
  // A ledge is a thin mint line; a mover is a block in the same mint with the line it rides along.
  for (const ledge of map.ledges)
    add("rect", {
      x: ledge.x,
      y: ledge.y,
      width: ledge.w,
      height: 6,
      class: "ledge",
    });
  for (const mover of map.movers) {
    add("line", {
      x1: mover.x + mover.w / 2,
      y1: mover.y + mover.h / 2,
      x2: mover.x + mover.w / 2 + mover.travel.x,
      y2: mover.y + mover.h / 2 + mover.travel.y,
      class: "rail",
    });
    add("rect", {
      x: mover.x,
      y: mover.y,
      width: mover.w,
      height: mover.h,
      class: "mover",
    });
  }
}

function drawLiquids(map: MapDef, add: AddShape) {
  // Goo and jets in the colour they wear, see-through as the scene draws them.
  for (const liquid of [...map.goo, ...map.streams])
    for (const copy of solidCopies(map, liquid))
      add("rect", {
        x: copy.x,
        y: copy.y,
        width: copy.w,
        height: copy.h,
        fill: TEAM[liquid.hue],
        "fill-opacity": 0.6,
      });
}

function drawBumpersAndPortals(map: MapDef, add: AddShape) {
  for (const bumper of map.bumpers)
    add("circle", {
      cx: bumper.x,
      cy: bumper.y,
      r: bumper.r,
      class: "bumper",
    });
  for (const portal of map.portals)
    for (const end of [portal.a, portal.b])
      add("circle", {
        cx: end.x,
        cy: end.y,
        r: portal.r,
        fill: "none",
        stroke: PORTAL[portal.hue],
        "stroke-width": 6,
      });
}

/** A small drawing of an arena from its map data: solids, both goals, the clouds and where the ball starts. */
export function mapThumb(map: MapDef): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${map.w} ${map.h}`);
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("fb-map-thumb");
  const add: AddShape = (tag, attributes) => {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes))
      node.setAttribute(name, String(value));
    svg.append(node);
  };
  drawTerrain(map, add);
  drawGoals(map, add);
  drawBarriers(map, add);
  drawPlatforms(map, add);
  drawLiquids(map, add);
  drawBumpersAndPortals(map, add);
  add("circle", {
    cx: map.ballAnchor.x,
    cy: map.ballAnchor.y,
    r: 9,
    class: "ball",
  });
  return svg;
}
