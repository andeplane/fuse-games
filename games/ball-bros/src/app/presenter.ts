import type { BallView } from "../engine/view.js";

/** One line of the final standings. */
export interface ResultRow {
  id: string;
  slot: number;
  name: string;
  you: boolean;
  bot: boolean;
  /** 1 for whoever still stands; ties share a place. */
  place: number;
  alive: boolean;
  saves: number;
  /** Enemy blocks broken. */
  broken: number;
  /** Own blocks left. */
  armor: number;
}
export type Model = NonNullable<ReturnType<typeof present>>;

type Arena = NonNullable<BallView["arena"]>;
type Base = Arena["bases"][number];
function effects(s: Arena, b: Base) {
  if (!b.alive) return "";
  const seconds = (until: number) => `${Math.ceil((until - s.tick) / 20)}s`;
  return [
    b.stunUntil > s.tick ? `STUN ${seconds(b.stunUntil)}` : "",
    b.shrink.length
      ? `SHRINK ×${b.shrink.length} ${seconds(b.shrink[0]!)}`
      : "",
    b.stickyUntil > s.tick ? `STICKY ${seconds(b.stickyUntil)}` : "",
    b.thiefUntil > s.tick ? `THIEF ${seconds(b.thiefUntil)}` : "",
    s.balls.some((ball) => ball.owner === b.id && ball.bomb) ? "BOMB BALL" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
function frenzy(rules: BallView["rules"], s: Arena) {
  if (s.tick >= rules.frenzy - rules.frenzyWarning && s.tick < rules.frenzy)
    return `FUSE FRENZY IN ${Math.ceil((rules.frenzy - s.tick) / 20)}`;
  if (s.tick >= rules.frenzy && s.tick < rules.frenzy + 60)
    return "FUSE FRENZY · BASES ON THE MOVE";
  return "";
}
function toast(
  { rules }: BallView,
  s: Arena,
  you: Base | undefined,
  launchHint: string,
) {
  if (s.phase === "countdown")
    return `GET READY · ${Math.ceil((rules.countdown - s.tick) / 20)}`;
  if (s.phase === "over") return "";
  if (you && !you.alive) return "CORE LOST · WATCH THE FINISH";
  if (you && s.balls.some((b) => b.held === you.id)) return launchHint;
  return frenzy(rules, s);
}
function cards(s: Arena) {
  return s.bases.map((b) => ({
    slot: b.slot,
    name: `P${b.slot + 1} ${b.name.toUpperCase()}`,
    alive: b.alive,
    armor: b.alive
      ? `${b.blocks.filter((k) => k.alive).length} / ${b.blocks.length}`
      : "CORE LOST",
    label: b.alive ? effects(s, b) || "ARMOR BLOCKS" : "SPECTATING",
  }));
}
/** The HUD is derived from the latest view, including corrected rollback outcomes. */
export function present(
  v: BallView,
  playerId?: string,
  host = false,
  touch = false,
) {
  const s = v.arena;
  if (!s) return undefined;
  const launchHint = touch ? "TAP LAUNCH" : "SPACE TO LAUNCH";
  const solo = playerId === undefined;
  const you = s.bases.find((b) => (solo ? !b.bot : b.id === playerId));
  const seconds = Math.floor(
    Math.max(0, v.rules.limit - Math.max(0, s.tick - v.rules.countdown)) / 20,
  );
  return {
    map: v.rules.maps[s.mapId].label,
    effects: [
      s.tick >= v.rules.frenzy ? `FUSE FRENZY · ${s.balls.length} BALLS` : "",
      you ? effects(s, you) : "",
    ]
      .filter(Boolean)
      .join(" · "),
    cards: cards(s),
    time: `${Math.floor(seconds / 60)
      .toString()
      .padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`,
    toast: toast(v, s, you, launchHint),
    result:
      s.phase === "over"
        ? result(v, s, { me: you?.id, solo, host })
        : undefined,
  };
}

function result(
  v: BallView,
  s: NonNullable<BallView["arena"]>,
  { me, solo, host }: { me: string | undefined; solo: boolean; host: boolean },
) {
  const winner = s.bases.find((b) => b.id === s.winner);
  // The arena keeps no order of elimination: whoever still stands shares first, the rest share what follows.
  const standing = s.bases.filter((b) => b.alive).length;
  const rows: ResultRow[] = s.bases
    .map((b) => ({
      id: b.id,
      slot: b.slot,
      name: b.name,
      you: b.id === me,
      bot: b.bot,
      place: b.alive || !standing ? 1 : standing + 1,
      alive: b.alive,
      saves: b.saves,
      broken: b.broken,
      armor: b.blocks.filter((k) => k.alive).length,
    }))
    .sort(
      (a, b) =>
        a.place - b.place ||
        b.broken - a.broken ||
        b.saves - a.saves ||
        a.slot - b.slot,
    );
  return {
    title: winner ? `${winner.name.toUpperCase()} WINS` : "ROUND DRAW",
    map: v.rules.maps[s.mapId].label,
    rows,
    /** -1 for a draw. */
    winnerSlot: winner?.slot ?? -1,
    solo,
    /** This device may start the next round. */
    host: solo || host,
    waiting: solo || host ? "" : "Waiting for the host",
  };
}
