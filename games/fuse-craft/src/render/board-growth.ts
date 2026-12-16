import {
  animateBrains,
  animateLinks,
  animateRecoil,
} from "./board-animation.js";
import { buildingFoot } from "./board-structures.js";
import { damageAnimation } from "./damage-plume.js";
import { constructionAnimation } from "./construction-effects.js";
import { hexCenter } from "./projection.js";
import { neuronAnimation, type NeuronVisual } from "./neuron-art.js";
import type { BoardScene } from "./board-state.js";
import type { Growth } from "./board-surface.js";
function animateStructureLinks(
  { cache, world }: BoardScene,
  { bornAt }: Growth,
) {
  const structureBorn = new Map(
    world.structures.map((s) => [s.cell, bornAt(`s${s.id}`)]),
  );
  const growingLinks = [
    ...cache.links.querySelectorAll<SVGGElement>(".network-link"),
  ].flatMap((element) => {
    const from = Number(element.getAttribute("data-from")),
      to = Number(element.getAttribute("data-to"));
    const born = bornAt(`l${from}-${to}`);
    if (born === Number.NEGATIVE_INFINITY) return [];
    // Grow out of the older end toward the newer one.
    const forward =
      (structureBorn.get(to) ?? 0) >= (structureBorn.get(from) ?? 0);
    return [
      {
        born,
        forward,
        paths: [...element.querySelectorAll<SVGPathElement>("path")],
      },
    ];
  });
  return growingLinks;
}
function neuronTracks(
  { cache, world }: BoardScene,
  { bornAt }: Growth,
  neuronVisuals: Map<number, NeuronVisual>,
) {
  const neurons = [
    ...cache.structures.querySelectorAll<SVGGElement>(
      ".structure-neuron .neuron-body",
    ),
  ].flatMap((element) => {
    const holder = element.closest(".structure");
    const cell = Number(holder?.getAttribute("data-cell"));
    const visual = neuronVisuals.get(cell);
    const structure = world.structures.find((s) => s.cell === cell);
    if (!visual || !structure) return [];
    const born = bornAt(`s${structure.id}`);
    const dendrites = new Map(
      visual.form.dendrites
        .filter((d) => d.toward !== null)
        .map((d) => [d.key, bornAt(`s${structure.id}/${d.key}`)] as const),
    );
    return [
      neuronAnimation(element, visual, {
        born,
        dendrites,
        dormant: !structure.connected,
      }),
    ];
  });
  return neurons;
}
export function prepareGrowth(
  scene: BoardScene,
  growth: Growth,
  neuronVisuals: Map<number, NeuronVisual>,
) {
  const { cache, reducedMotion } = scene;
  const orbits = [
    ...cache.structures.querySelectorAll<SVGGElement>(".supply-orbit"),
  ];

  const neurons = neuronTracks(scene, growth, neuronVisuals);
  const growingLinks = animateStructureLinks(scene, growth);
  growth.prune();
  const constructionAnimations = [
    ...cache.structures.querySelectorAll<SVGGElement>(".construction-body"),
  ].map(constructionAnimation);
  const damageAnimations = [
    ...cache.structures.querySelectorAll<SVGGElement>(".damage-plume"),
  ].map(damageAnimation);
  return (frameNow: number, brains: ReturnType<typeof brainShapes>) => {
    for (const animateDamage of damageAnimations)
      animateDamage(frameNow, reducedMotion);
    for (const animateSite of constructionAnimations)
      animateSite(frameNow, reducedMotion);
    animateRecoil(cache.structures, cache.recoil, frameNow, reducedMotion);
    // Absolute presentation time preserves phase when authoritative stock/HP
    // changes rebuild the structure markup. No simulation state is advanced.
    for (const orbit of orbits)
      orbit.style.transform = `rotate(${reducedMotion ? 0 : ((frameNow % 5000) * 360) / 5000}deg)`;
    for (const animateNeuron of neurons) animateNeuron(frameNow, reducedMotion);
    animateBrains(brains, cache.recoil, frameNow, reducedMotion);
    animateLinks(growingLinks, frameNow, reducedMotion);
    cache.creep.animate(frameNow, reducedMotion);
  };
}
export function brainShapes({ cache, world, width }: BoardScene) {
  const brains = world.structures
    .filter((s) => s.kind === "brain" && s.connected)
    .flatMap((s) => {
      const art = cache.structures.querySelector<SVGGElement>(
        `.structure[data-cell="${s.cell}"] .building-art`,
      );
      const { x, y } = hexCenter(width, s.cell);
      return art ? [{ cell: s.cell, art, x, foot: y + buildingFoot }] : [];
    });
  return brains;
}
