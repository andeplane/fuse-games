import {
  APPLY,
  GIG,
  HOURS,
  PAID_HOURS,
  QUIT,
  RAISE,
  WORK,
} from "../game/action-ids.js";
import { CLOTHING_NAMES, COURSES, JOBS } from "../game/data/jobs.js";
import { EMPLOYERS, PLACES, WORKPLACE } from "../game/data/places.js";
import { gigWage, hiring, marketWage } from "../game/economy.js";
import { hireOdds, missing } from "../game/employment.js";
import { type FuseLanePlayerView, type FuseLaneView } from "../game/game.js";
import { type PlayerState } from "../game/state.js";
import { type Card, type Section } from "./screen-model.js";
import { actEntry, card } from "./offers.js";
import { hours, money } from "./labels.js";

export function workCard(
  view: FuseLaneView,
  me: PlayerState,
  place: number,
): Card | undefined {
  if (me.job < 0 || WORKPLACE[JOBS[me.job]!.employer] !== place) return;
  const job = JOBS[me.job]!;
  const dressed = me.clothes.slice(job.uniform).some((weeks) => weeks > 0);
  return card({
    key: "work",
    title: `Work a shift · ${job.title}`,
    detail: `Paid ${PAID_HOURS}h at $${me.wage.toFixed(2)}/h. Dependability +1`,
    price: `+${money(Math.round(me.wage * PAID_HOURS))}`,
    hours: hours(HOURS.work),
    icon: "ui-work",
    entry: actEntry(view, place, WORK),
    enabled: dressed,
    note: dressed
      ? ""
      : `Needs ${CLOTHING_NAMES[job.uniform]!.toLowerCase()} clothes`,
  });
}

export function jobHub(
  view: FuseLaneView,
  me: PlayerState,
  players: FuseLanePlayerView[],
  place: number,
): Section[] {
  const economy = view.economy;
  const mine = me.job >= 0 ? JOBS[me.job]! : undefined;
  const yours: Card[] = [
    card({
      key: "gig",
      title: "Gig work",
      detail: "Deliveries and rides. Pays now, builds nothing",
      price: `+${money(Math.round(gigWage(economy) * PAID_HOURS))}`,
      hours: hours(HOURS.gig),
      icon: "ui-work",
      entry: actEntry(view, place, GIG),
    }),
  ];
  if (mine) {
    const market = marketWage(economy, mine);
    yours.unshift(
      card({
        key: "raise",
        title: "Ask for a raise",
        detail: `You earn $${me.wage.toFixed(2)}/h; the market pays $${market.toFixed(2)}/h`,
        hours: hours(HOURS.raise),
        icon: "ui-career",
        entry: actEntry(view, place, RAISE),
        enabled: market > me.wage,
        note: market > me.wage ? "" : "You're already above market",
      }),
      card({
        key: "quit",
        title: "Quit your job",
        detail: `${mine.title} at ${EMPLOYERS[mine.employer]}`,
        icon: "ui-career",
        entry: actEntry(view, place, QUIT),
      }),
    );
  }
  const list = postings(view, me, players, place, JOBS.keys());
  return [
    {
      title: "You",
      cards: yours,
      info: mine
        ? `${mine.title} at ${EMPLOYERS[mine.employer]}, $${me.wage.toFixed(2)}/h`
        : "Unemployed",
    },
    { title: "Postings", cards: list },
  ];
}

/**
 * Job postings as cards, the ones you qualify for first, then by wage: every job at the Job Hub, an employer's own at
 * its gate (the factory, the docks).
 */
function postings(
  view: FuseLaneView,
  me: PlayerState,
  players: FuseLanePlayerView[],
  place: number,
  jobs: Iterable<number>,
): Card[] {
  const economy = view.economy;
  const nameOf = (id: string) =>
    players.find((player) => player.id === id)?.name ?? "someone";
  const rows = [...jobs].map((index) => {
    const job = JOBS[index]!;
    const held = view.holders[index],
      reasons = missing(me, job),
      wage = marketWage(economy, job);
    const open = hiring(economy, job.employer);
    const needs = [
      job.degrees.length
        ? job.degrees.map((course) => COURSES[course]!.name).join(" + ")
        : "",
      `dep ${job.dep === 10 ? 0 : job.dep}`,
      `exp ${job.exp}`,
      CLOTHING_NAMES[job.uniform]!.toLowerCase(),
    ].filter(Boolean);
    function note(): string {
      if (me.job === index) return "Your job";
      if (held !== undefined) return `Held by ${nameOf(held)}`;
      if (!open) return "Hiring freeze";
      if (me.failed.includes(index)) return "No openings this week";
      if (reasons.length) return `Missing ${reasons.join(", ")}`;
      return job.sure
        ? "Sure thing"
        : `${Math.max(0, Math.min(100, hireOdds(economy, me)))}% odds`;
    }
    const posting = card({
      key: `job-${index}`,
      title: `${job.title} · ${EMPLOYERS[job.employer]}`,
      detail: `Needs ${needs.join(", ")}`,
      price: `$${wage.toFixed(2)}/h`,
      hours: hours(HOURS.apply),
      icon: "ui-career",
      entry: actEntry(view, place, APPLY, index),
      enabled:
        held === undefined &&
        me.job !== index &&
        open &&
        !me.failed.includes(index),
      note: note(),
    });
    return { posting, qualified: reasons.length === 0, wage };
  });
  // Ordered by what you qualify for, never by whether you just applied: a posting you tried stays where you tapped it
  // and shows the answer, rather than jumping away.
  rows.sort(
    (a, b) => Number(b.qualified) - Number(a.qualified) || b.wage - a.wage,
  );
  return rows.map((row) => row.posting);
}

/** An employer's gate: its own jobs, applied for on the spot. */
export function gate(
  view: FuseLaneView,
  me: PlayerState,
  players: FuseLanePlayerView[],
  place: number,
): Section[] {
  const employer = PLACES[place]!.employer;
  const ladder = [...JOBS.keys()].filter(
    (index) => JOBS[index]!.employer === employer,
  );
  return [
    {
      title: `Jobs at ${EMPLOYERS[employer]}`,
      info: "Apply here, or for any job at the Job Hub.",
      cards: postings(view, me, players, place, ladder),
    },
  ];
}
