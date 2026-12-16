import type { GameMap } from "./map.js";
import { DIRS, openTile } from "./flow.js";
import { MAX_XP, levelOf, maxEnergy, maxHp, respawnSteps } from "./hero.js";
import { div } from "./math.js";
import { KITS, kitHas, longest, type SpellEffect } from "./spells.js";
import { ORDER_KINDS, castable, type Order } from "./orders.js";
import {
  ITEMS,
  ITEM_SLOTS,
  SHIELD_STEPS,
  bonusOf,
  slotCooldown,
} from "./items.js";
import {
  CAST_WAIT,
  FOCUS_GIVE_UP,
  GOLD,
  MAX_SEATS,
  QUEUE_MAX,
  HERO,
  HERO_KINDS,
  STEER_MAX,
  TILE,
  teamOf,
} from "./tuning.js";
import { MARKS, type Hero, type Player } from "./world.js";
import { MAX_ID, insideMap, isInt, readTarget } from "./input-values.js";
import { tuple, list, positionInMap } from "./checkpoint-fields.js";

const COUNT = MAX_ID;
const ORDER_ARGS = {
  move: 2,
  attackMove: 2,
  attack: 2,
  cast: 5,
} satisfies Record<Order["type"], number>;

function castOrder(args: unknown[], map: GameMap): Order | undefined {
  const [slot, x, y, of, id] = args;
  if (!isInt(slot, 0, 3) || !insideMap(map, x, y)) return;
  const target = of === -1 && id === -1 ? { of, id } : readTarget(of, id);
  if (target) return { type: "cast", slot, x, y: y as number, ...target };
}

/** A queued order on `map`: a move to an open tile, an attack on a target, or a cast of a slot at a tile. */
function order(raw: unknown, map: GameMap): Order | undefined {
  if (!Array.isArray(raw)) return;
  const [kind, ...args] = raw as unknown[];
  if (!isInt(kind, 0, ORDER_KINDS.length - 1)) return;
  const type = ORDER_KINDS[kind]!;
  if (args.length !== ORDER_ARGS[type]) return;
  if (type === "attack") {
    const target = readTarget(args[0], args[1]);
    return target && { type, ...target };
  }
  if (type === "cast") return castOrder(args, map);
  const [x, y] = args;
  if (!insideMap(map, x, y) || !openTile(map, x, y as number)) return;
  return { type, x, y: y as number };
}

function loadout(t: unknown[]) {
  // Items (`items.ts`): a slot holds an item of the shop or nothing, its cooldown never outlasts its active's, and a
  // SHIELD never outlasts the longest one, nor a fall.
  const items = tuple(t[28], ITEM_SLOTS);
  if (!items?.every((id) => isInt(id, -1, ITEMS.length - 1))) return;
  const slotsCd = tuple(t[29], ITEM_SLOTS);
  if (
    !slotsCd?.every((left, slot) =>
      isInt(left, 0, slotCooldown(items[slot] as number)),
    )
  )
    return;
  const shield = t[30];
  if (!isInt(shield, 0, t[3] === 0 ? 0 : SHIELD_STEPS)) return;
  const bonus = bonusOf(items as number[]);
  // Gold (`gold.ts`): a bounded purse and streak, and per seat a countdown of hits that never outlasts the window.
  const [gold, streak] = [t[25], t[26]];
  if (!isInt(gold, 0, GOLD.max) || !isInt(streak, 0, GOLD.streakMax)) return;
  const hurt = tuple(t[27], MAX_SEATS);
  if (!hurt?.every((left) => isInt(left, 0, GOLD.assistWindow))) return;
  return { items, slotsCd, bonus, shield, gold, streak, hurt };
}

function orders(t: unknown[], map: GameMap) {
  const hp = t[3],
    rawQueue = t[23],
    wait = t[24];
  // Queued orders (`orders.ts`): a bounded list; only a living hero's first order, a cast, waits, and not for long.
  const queue = list(rawQueue, QUEUE_MAX, (each) => order(each, map));
  if (!queue || !isInt(wait, 0, CAST_WAIT - 1)) return;
  if (wait > 0 && (hp === 0 || queue[0]?.type !== "cast")) return;
  const state = focusState(t);
  if (!state) return;
  return { queue, wait, ...state };
}

function validFocus(
  focus: unknown,
  lost: unknown,
  {
    hp,
    sweep,
    steerX,
    steerY,
  }: {
    hp: unknown;
    sweep: unknown;
    steerX: unknown;
    steerY: unknown;
  },
) {
  return (
    isInt(focus, 0, COUNT) &&
    isInt(lost, 0, FOCUS_GIVE_UP - 1) &&
    hp !== 0 &&
    sweep === 0 &&
    steerX === 0 &&
    steerY === 0
  );
}

function focusState(t: unknown[]) {
  const hp = t[3],
    goal = t[9],
    steerX = t[10],
    steerY = t[11];
  const [focusOf, focus, lost, sweep] = t.slice(19, 23);
  // A focus (`focus.ts`) belongs to a living hero off the stick and not on an attack-move, and has been lost less
  // than the give-up; an attack-move is a move, so it has a goal. Whom a focus names is checked against the world.
  if (!isInt(focusOf, -1, MARKS.length - 1) || !isInt(sweep, 0, 1)) return;
  if (focusOf === -1) {
    if (focus !== -1 || lost !== 0) return;
  } else if (!validFocus(focus, lost, { hp, sweep, steerX, steerY })) return;
  if (sweep === 1 && goal === -1) return;
  return { focusOf, focus, lost, sweep };
}

function statuses(t: unknown[], map: GameMap) {
  const hp = t[3];
  const [kindIndex, cloak, blitz, flare, flareLeft] = t.slice(14, 19);
  if (!isInt(kindIndex, 0, HERO_KINDS.length - 1)) return;
  const kind = HERO_KINDS[kindIndex]!;
  // A status only its own kit casts, never on a dead hero; a flare marks an open tile exactly while it burns.
  const most = (effect: SpellEffect) =>
    kitHas(kind, effect) && hp !== 0 ? longest(effect) : 0;
  if (!isInt(cloak, 0, most("cloak")) || !isInt(blitz, 0, most("blitz")))
    return;
  if (!isInt(flareLeft, 0, most("flare"))) return;
  if (flareLeft === 0 ? flare !== -1 : !isInt(flare, 0, COUNT)) return;
  const marked = flare as number;
  if (
    marked !== -1 &&
    !openTile(map, marked % map.width, div(marked, map.width))
  )
    return;
  return { kind, cloak, blitz, flareLeft, marked };
}

function combatVitals(
  {
    hp,
    energy,
    cooldown,
    respawn,
    facing,
  }: Record<"hp" | "energy" | "cooldown" | "respawn" | "facing", unknown>,
  level: number,
  kind: Hero["kind"],
  bonus: ReturnType<typeof bonusOf>,
) {
  if (!isInt(hp, 0, maxHp(level, kind) + bonus.hp)) return;
  if (!isInt(energy, 0, maxEnergy(level) + bonus.energy)) return;
  // A living hero has no respawn timer; a dead one has one running and its gun at rest.
  if (hp > 0 ? respawn !== 0 : !isInt(respawn, 1, respawnSteps(level))) return;
  if (!isInt(cooldown, 0, hp > 0 ? HERO.cooldown : 0)) return;
  if (!isInt(facing, 0, DIRS.length - 1)) return;
  return { hp, energy, cooldown, respawn, facing };
}

function vitals(
  t: unknown[],
  map: GameMap,
  kind: Hero["kind"],
  bonus: ReturnType<typeof bonusOf>,
) {
  const [seat, rawX, rawY, hp, energy, xp, cooldown, respawn, facing] = t;
  const quiet = t[13];
  // Steps since it last fought, counted up to calm.
  if (!isInt(quiet, 0, HERO.calm)) return;
  if (!isInt(seat, 0, MAX_SEATS - 1) || !isInt(xp, 0, MAX_XP)) return;
  const level = levelOf(xp);
  const position = positionInMap(map, rawX, rawY);
  if (!position) return;
  const { x, y } = position;
  if (!openTile(map, div(x, TILE), div(y, TILE))) return;
  const combat = combatVitals(
    { hp, energy, cooldown, respawn, facing },
    level,
    kind,
    bonus,
  );
  if (!combat) return;
  return {
    seat,
    x,
    y,
    hp: combat.hp,
    energy: combat.energy,
    xp,
    cooldown: combat.cooldown,
    respawn: combat.respawn,
    facing: combat.facing,
    quiet,
  };
}

function movement(t: unknown[], map: GameMap, kind: Hero["kind"]) {
  const goal = t[9],
    steerX = t[10],
    steerY = t[11];
  // A move goal is any open tile, at most one per hero, so the flow cache stays bounded.
  if (goal !== -1) {
    if (!isInt(goal, 0, map.width * map.height - 1)) return;
    if (!openTile(map, goal % map.width, div(goal, map.width))) return;
  }
  if (!isInt(steerX, -STEER_MAX, STEER_MAX)) return;
  if (!isInt(steerY, -STEER_MAX, STEER_MAX)) return;
  // One cooldown per slot, never above the slot's own (a passive's is 0).
  const kit = KITS[kind];
  const spells = tuple(t[12], kit.length);
  if (!spells?.every((left, slot) => isInt(left, 0, kit[slot]!.cooldown)))
    return;
  // A held stick cancels a move, and a move releases the stick, so a hero never has both.
  if (goal !== -1 && (steerX !== 0 || steerY !== 0)) return;
  return { steerX, steerY, goal, spells };
}

function hero(raw: unknown, map: GameMap): Hero | undefined {
  const t = tuple(raw, 31);
  if (!t) return;
  const kit = loadout(t);
  if (!kit) return;
  const { items, slotsCd, bonus, shield, gold, streak, hurt } = kit;
  const pending = orders(t, map);
  if (!pending) return;
  const { queue, wait, focusOf, focus, lost, sweep } = pending;
  const effects = statuses(t, map);
  if (!effects) return;
  const { kind, cloak, blitz, marked, flareLeft } = effects;
  const health = vitals(t, map, kind, bonus);
  if (!health) return;
  const { seat, x, y, hp, energy, xp, cooldown, respawn, facing, quiet } =
    health;
  const motion = movement(t, map, kind);
  if (!motion) return;
  const { steerX, steerY, goal, spells } = motion;
  return {
    seat,
    x,
    y,
    hp,
    energy,
    xp,
    cooldown,
    respawn: respawn as number,
    facing,
    goal: goal as number,
    steerX,
    steerY,
    spells: spells as number[],
    quiet,
    kind,
    cloak,
    blitz,
    flare: marked,
    flareLeft,
    focusOf,
    focus: focus as number,
    lost: lost as number,
    sweep,
    queue,
    wait,
    gold,
    streak,
    hurt: hurt as number[],
    items: items as number[],
    itemCooldowns: slotsCd as number[],
    shield,
  };
}

function validHits(h: Hero, seats: ReadonlySet<number>) {
  // Only an enemy hero in play hits a hero, and a fallen hero's hits were cleared.
  for (const [seat, left] of h.hurt.entries())
    if (
      left > 0 &&
      (h.hp === 0 || !seats.has(seat) || teamOf(seat) === teamOf(h.seat))
    )
      return false;
  return true;
}
interface TargetContext {
  map: GameMap;
  seats: ReadonlySet<number>;
  nextId: number;
}
function aimable(
  { map, seats, nextId }: TargetContext,
  seat: number,
  { of, id }: { of: number; id: number },
): boolean {
  // A focus names an enemy hero in play, a turret or fort, or a unit id already given out; it may since have died
  // (the next step drops it), but never a friend.
  if (of === 0) return id < nextId;
  if (of === 1) return seats.has(id) && teamOf(id) !== teamOf(seat);
  const kind = map.sites[id]?.kind;
  return kind === "turret" || kind === "fort";
}

function validQueue(h: Hero, context: TargetContext) {
  const { map, seats, nextId } = context;
  // A queued attack names what a focus may; a queued cast's chosen target any unit given out, seat in play or site.
  for (const o of h.queue) {
    if (o.type === "attack" && !aimable(context, h.seat, o)) return false;
    if (o.type !== "cast" || o.of < 0) continue;
    if (!castable(map, nextId, (seat) => seats.has(seat), o.of, o.id))
      return false;
  }
  return true;
}

function validTargets(
  map: GameMap,
  heroes: Hero[],
  seats: ReadonlySet<number>,
  nextId: number,
) {
  const context = { map, seats, nextId };
  for (const h of heroes) {
    if (
      h.focusOf >= 0 &&
      !aimable(context, h.seat, { of: h.focusOf, id: h.focus })
    )
      return false;
    if (!validHits(h, seats)) return false;
    if (!validQueue(h, context)) return false;
  }
  return true;
}

export function readHeroes(
  rawHeroes: unknown,
  map: GameMap,
  players: Player[],
  seats: ReadonlySet<number>,
  nextId: number,
) {
  // One hero per player, in the players' order.
  const heroes = list(rawHeroes, MAX_SEATS, (each) => hero(each, map));
  if (
    !heroes ||
    heroes.length !== players.length ||
    heroes.some((h, index) => h.seat !== players[index]!.seat)
  )
    return;
  if (!validTargets(map, heroes, seats, nextId)) return;
  return heroes;
}
