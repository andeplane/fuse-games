import { SIZE } from "../maps/layout.js";
import { EXTRACTION_TICKS } from "./types.js";
import { CAPACITY } from "../capacity.js";
import { isBrain } from "../ai/index.js";
import { parseGameplayOptions } from "../options/index.js";
import { CAMPAIGNS, DOGFIGHTS, MISSION_COUNT } from "../campaign/index.js";
import { isCheckpointShot, MAX_SHOTS } from "../ordnance/index.js";
import type { Actor, Item, MissionState, Objective, Prop } from "./types.js";

type RecordValue = Record<string, unknown>;
const record = (v: unknown): v is RecordValue =>
  !!v && typeof v === "object" && !Array.isArray(v);
const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const fixed = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(256 * v) && v >= min && v <= max;
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length <= max;
const option = (v: unknown, values: readonly string[]) =>
  typeof v === "string" && values.includes(v);
const array = (v: unknown, n: number): v is unknown[] =>
  Array.isArray(v) && v.length <= n;
const distinct = (values: readonly unknown[]) =>
  new Set(values).size === values.length;
const color = (v: unknown) => option(v, ["red", "blue", "yellow", "green"]);
const flag = (x: unknown) => typeof x === "boolean";
const fields = (names: string) => new Set(names.split(" "));
const shape = {
  actor: fields(
    "id seat role escort dir hp maxHp inventory weapon lock slideX slideY specialHeld usedSpecial walking lastShot deathTick score kills friendlies speed skill brain objectiveIndex characterIndex flamed poisoned petrified confused x y",
  ),
  skill: fields("move track shoot delay flags"),
  objective: fields("kind description flags index required count done"),
  item: fields("x y id kind hp objectiveIndex sprite escort objectFlags solid"),
  prop: fields("x y kind objectIndex hp impassable w h objectFlags"),
  mission: fields(
    "mode campaign mission seed rng tick nextEnemy goodGuysPresent gameplay width height tiles decor props seen seenCount surveyArea actors shots items doors keys keyring objectives objective extraction outcome winners",
  ),
  key: fields("x y color"),
  door: fields("x y key timer horizontal"),
};
const keys = (v: RecordValue, allowed: ReadonlySet<string>) =>
  Object.keys(v).every((key) => allowed.has(key));
const pos = (v: RecordValue) =>
  fixed(v.x, 0, 1023.99609375) && fixed(v.y, 0, 767.99609375);
const idx = (v: unknown, n: number) => v === null || integer(v, 0, n - 1);
const weapon = (v: unknown) => integer(v, 0, 15);
function actor(a: unknown, tick: number, n: number): a is Actor {
  if (!record(a) || !keys(a, shape.actor)) return false;
  const skill = a.skill;
  return (
    actorIdentity(a) &&
    actorLoadout(a) &&
    actorMotion(a, tick) &&
    actorSkill(skill) &&
    actorState(a, n)
  );
}

function actorIdentity(a: RecordValue): boolean {
  return (
    pos(a) &&
    text(a.id, 32) &&
    /^(player|enemy|prisoner)-[0-9]{1,10}$/.test(a.id) &&
    (a.seat === null
      ? option(a.role, ["guard", "heavy", "scout", "hostage"])
      : text(a.seat, 128) && a.seat.length > 0 && a.role === "player") &&
    integer(a.dir, 0, 7) &&
    (a.escort === null || (a.role === "hostage" && text(a.escort, 32)))
  );
}

function actorLoadout(a: RecordValue): boolean {
  return (
    integer(a.maxHp, 1, 10000) &&
    integer(a.hp, 0, a.maxHp) &&
    array(a.inventory, 3) &&
    a.inventory.length > 0 &&
    a.inventory.every(weapon) &&
    distinct(a.inventory) &&
    integer(a.weapon, 0, 15) &&
    a.inventory.includes(a.weapon) &&
    integer(a.lock, 0, 1000)
  );
}

function actorMotion(a: RecordValue, tick: number): boolean {
  return (
    fixed(a.slideX, -4096, 4096) &&
    fixed(a.slideY, -4096, 4096) &&
    flag(a.specialHeld) &&
    flag(a.usedSpecial) &&
    flag(a.walking) &&
    integer(a.lastShot, -1, tick) &&
    integer(a.deathTick, -1, tick) &&
    (a.hp === 0) === (a.deathTick !== -1) &&
    integer(a.score, -0x7fffffff, 0x7fffffff) &&
    integer(a.kills, 0, 0x7fffffff) &&
    integer(a.friendlies, 0, 0x7fffffff) &&
    integer(a.speed, 1, 2048)
  );
}

function actorSkill(skill: unknown): boolean {
  return (
    record(skill) &&
    keys(skill, shape.skill) &&
    integer(skill.move, 0, 100) &&
    integer(skill.track, 0, 100) &&
    integer(skill.shoot, 0, 100) &&
    integer(skill.delay, 0, 65535) &&
    integer(skill.flags, 0, 0x7fffffff)
  );
}

function actorState(a: RecordValue, objectives: number): boolean {
  return (
    isBrain(a.brain) &&
    idx(a.objectiveIndex, objectives) &&
    integer(a.characterIndex, 0, 255) &&
    integer(a.flamed, 0, 10) &&
    integer(a.poisoned, 0, 147) &&
    integer(a.petrified, 0, 95) &&
    integer(a.confused, 0, 700)
  );
}

function objective(o: unknown): o is Objective {
  return (
    record(o) &&
    keys(o, shape.objective) &&
    option(o.kind, [
      "kill",
      "collect",
      "destroy",
      "rescue",
      "investigate",
      "dogfight",
    ]) &&
    text(o.description, 500) &&
    integer(o.count, 0, 4096) &&
    integer(o.required, 0, 4096) &&
    integer(o.done, 0, 4096) &&
    integer(o.flags, 0, 65535) &&
    (o.index === undefined || integer(o.index, 0, 255))
  );
}
function item(i: unknown, n: number, actors: readonly Actor[]): i is Item {
  return (
    record(i) &&
    keys(i, shape.item) &&
    pos(i) &&
    text(i.id, 32) &&
    option(i.kind, ["core", "reactor", "medkit", "hostage"]) &&
    integer(i.hp, 0, 10000) &&
    idx(i.objectiveIndex, n) &&
    integer(i.sprite, -1, 1024) &&
    (i.escort === null ||
      (i.kind === "hostage" &&
        actors.some((a) => a.seat !== null && a.id === i.escort))) &&
    integer(i.objectFlags, 0, 65535) &&
    flag(i.solid)
  );
}
function prop(p: unknown): p is Prop {
  return (
    record(p) &&
    keys(p, shape.prop) &&
    pos(p) &&
    text(p.kind, 64) &&
    integer(p.objectIndex, 0, 255) &&
    integer(p.hp, 0, 10000) &&
    flag(p.impassable) &&
    integer(p.w, 0, 64) &&
    integer(p.h, 0, 64) &&
    integer(p.objectFlags, 0, 65535)
  );
}
const rows = (v: unknown, chars: RegExp): v is string[] =>
  array(v, SIZE) &&
  v.length === SIZE &&
  v.every(
    (row) => typeof row === "string" && row.length === SIZE && chars.test(row),
  );
/** The header defines the dimensions, tick and mission used when checking links between objects. */
type MissionHeader = RecordValue &
  Pick<MissionState, "mode" | "tick" | "nextEnemy" | "tiles">;

function validMissionIndex(s: RecordValue) {
  if (
    !option(s.mode, ["campaign", "dogfight"]) ||
    !parseGameplayOptions(s.gameplay) ||
    !integer(s.campaign, -1, CAMPAIGNS.length - 1)
  )
    return false;
  const missionCount =
    s.mode === "dogfight"
      ? DOGFIGHTS.length
      : s.campaign < 0
        ? MISSION_COUNT
        : CAMPAIGNS[s.campaign]!.missions.length;
  return integer(s.mission, 0, missionCount - 1);
}

function missionHeader(s: RecordValue): s is MissionHeader {
  if (
    !validMissionIndex(s) ||
    !integer(s.seed, 0, 0xffffffff) ||
    !integer(s.rng, 0, 0xffffffff) ||
    !integer(s.tick, 0, 0x7fffffff) ||
    !integer(s.nextEnemy, 0, s.tick + 256) ||
    !flag(s.goodGuysPresent) ||
    s.width !== SIZE ||
    s.height !== SIZE ||
    !rows(s.tiles, /^[#.ED+]+$/) ||
    !rows(s.decor, /^[ .12rd]+$/) ||
    !rows(s.seen, /^[01]+$/) ||
    !integer(s.surveyArea, 1, SIZE * SIZE) ||
    !integer(s.seenCount, 0, SIZE * SIZE)
  )
    return false;
  return (
    s.seen.reduce((sum, row) => sum + row.split("1").length - 1, 0) ===
    s.seenCount
  );
}

/** Objects linked to the arena tiles, actor identities or objective slots. */
function mapObjects(
  s: MissionHeader,
  objectives: number,
  actors: readonly Actor[],
): boolean {
  if (
    !array(s.items, 1024) ||
    !s.items.every((v): v is Item => item(v, objectives, actors)) ||
    !distinct(s.items.map((i) => i.id)) ||
    !array(s.props, 4096) ||
    !s.props.every(prop) ||
    !array(s.keys, 4) ||
    !s.keys.every(
      (k) => record(k) && keys(k, shape.key) && pos(k) && color(k.color),
    ) ||
    !array(s.keyring, 4) ||
    !s.keyring.every(color) ||
    !distinct(s.keyring) ||
    !array(s.doors, 512)
  )
    return false;
  const terrain = s.tiles;
  if (
    !s.doors.every(
      (d) =>
        record(d) &&
        keys(d, shape.door) &&
        flag(d.horizontal) &&
        integer(d.x, 0, SIZE - 1) &&
        integer(d.y, 0, SIZE - 1) &&
        (d.key === null || color(d.key)) &&
        integer(d.timer, 0, 30) &&
        terrain[d.y]![d.x] === (d.timer ? "+" : "D"),
    )
  )
    return false;
  return true;
}

function actorLinks(
  actors: readonly Actor[],
  players: readonly Actor[],
  os: readonly Objective[],
  nextEnemy: number,
): boolean {
  return !actors.some((a) =>
    a.role === "hostage"
      ? a.id !== "prisoner-0" ||
        a.objectiveIndex === null ||
        os[a.objectiveIndex]?.kind !== "rescue" ||
        (a.escort === null) !== !!(a.skill.flags & (1 << 18)) ||
        (a.escort !== null && !players.some((p) => p.id === a.escort))
      : a.seat === null
        ? !a.id.startsWith("enemy-") || Number(a.id.slice(6)) >= nextEnemy
        : !a.id.startsWith("player-"),
  );
}

function validDogfightObjective(os: readonly Objective[]) {
  const goal = os[0];
  return (
    os.length === 1 &&
    goal?.kind === "dogfight" &&
    goal.count === 1 &&
    goal.required === 1 &&
    goal.done <= 1 &&
    goal.flags === 0
  );
}

function validActors(
  actors: unknown[],
  tick: number,
  objectiveCount: number,
): actors is Actor[] {
  return (
    actors.every((v): v is Actor => actor(v, tick, objectiveCount)) &&
    distinct(actors.map((a) => a.id))
  );
}
function validPlayers(players: readonly Actor[]) {
  return (
    players.length > 0 &&
    players.length <= CAPACITY &&
    distinct(players.map((a) => a.seat))
  );
}
function validShots(shots: unknown, actors: readonly Actor[]) {
  const ids = new Set(actors.map((a) => a.id));
  return (
    array(shots, MAX_SHOTS) &&
    shots.every((shot) => isCheckpointShot(shot) && ids.has(shot.owner))
  );
}

export function isMissionState(s: unknown): s is MissionState {
  if (!record(s) || !keys(s, shape.mission)) return false;
  if (!missionHeader(s)) return false;
  const os = s.objectives;
  if (
    !array(os, 16) ||
    !os.every(objective) ||
    (s.mode === "dogfight" && !validDogfightObjective(os)) ||
    !objective(s.objective) ||
    !array(s.actors, 256)
  )
    return false;
  const actors = s.actors;
  if (!validActors(actors, s.tick, os.length)) return false;
  const players = actors.filter((a) => a.seat !== null);
  if (!actorLinks(actors, players, os, s.nextEnemy)) return false;
  if (!validPlayers(players) || !validShots(s.shots, actors)) return false;
  if (!mapObjects(s, os.length, actors)) return false;
  return validOutcome(s, players);
}

function validOutcome(s: MissionHeader, players: readonly Actor[]) {
  if (
    !integer(s.extraction, 0, EXTRACTION_TICKS) ||
    !option(s.outcome, ["playing", "victory", "defeat"]) ||
    !array(s.winners, CAPACITY) ||
    !distinct(s.winners) ||
    !s.winners.every((w) => players.some((a) => a.seat === w && a.hp > 0))
  )
    return false;
  return s.outcome === "victory"
    ? s.extraction === EXTRACTION_TICKS && s.winners.length > 0
    : s.winners.length === 0;
}
