import { type HudModel, type ScreenModel } from "./screen-model.js";
import { TICKS_PER_SECOND, WEEK_HOURS } from "../game/basics.js";
import { FLU, NO_EVENT, PICKPOCKETS, eventChip } from "../game/data/events.js";
import { CLOTHING_NAMES, JOBS } from "../game/data/jobs.js";
import { EMPLOYERS, PLACES } from "../game/data/places.js";
import { type FuseLanePlayerView, type FuseLaneView } from "../game/game.js";
import { groceryCapacity, type PlayerState, wearing } from "../game/state.js";
import { colorOf, goalBars, money, weeks } from "./labels.js";
import { type Tip } from "./tips.js";

/**
 * Whether a toast is news on this page: each player's message count as last seen here, where their first frame is the
 * baseline (a message from before the page loaded, or from before their turn came round, is old news) and every
 * message after that is new.
 */
export function toastTracker(): (
  toast: NonNullable<ScreenModel["toast"]>,
) => boolean {
  const seen = new Map<string, number>();
  return ({ owner, n }) => {
    const last = seen.get(owner);
    seen.set(owner, n);
    return last !== undefined && n > last;
  };
}

export function groceryStock(me: PlayerState): HudModel["chips"][number] {
  const cap = groceryCapacity(me);
  const excess = me.groceries - cap;
  const warning =
    excess <= 0
      ? ""
      : cap === 0
        ? " · No fridge, spoils Monday"
        : ` · ${weeks(excess)} will spoil Monday`;
  return {
    label: `Groceries: ${weeks(me.groceries)}${warning}`,
    warn: Boolean(warning) || (me.groceries === 0 && me.meal === 0),
  };
}

export const mealCovered = "Meal covered this week";

// ---- the rest of the screen ----------------------------------------------------------------------------------

function playerLocation(me: PlayerState): string {
  return me.done
    ? "Week over. Sleeping it off"
    : me.dest >= 0
      ? `Walking to ${PLACES[me.dest]!.name}`
      : me.inside >= 0
        ? `At ${PLACES[me.inside]!.name}`
        : "Out in Fusetown";
}
function statusChips(me: PlayerState): HudModel["chips"] {
  const best = wearing(me);
  return [
    groceryStock(me),
    ...(me.meal > 0 ? [{ label: mealCovered, warn: false }] : []),
    {
      label:
        best < 0
          ? "Wearing: no usable clothes"
          : `Wearing: ${CLOTHING_NAMES[best]} · ${weeks(me.clothes[best]!)} left`,
      warn: best < 0 || me.clothes[best]! <= 1,
    },
    {
      label:
        me.rentOwed > 0
          ? `Owes ${money(me.rentOwed)}`
          : me.rentWeeks === 0
            ? "Rent due"
            : `Rent ${me.rentWeeks}w`,
      warn: me.rentOwed > 0 || me.rentWeeks === 0,
    },
    ...(me.loan > 0
      ? [{ label: `Loan ${money(me.loan)}`, warn: me.loanLate > 0 }]
      : []),
  ];
}
export function hud(
  view: FuseLaneView,
  you: FuseLanePlayerView,
  news: boolean,
  suggestions: readonly Tip[],
): HudModel {
  const me = you.state;
  const used = Math.round(you.hours * 10) / 10;
  const job = me.job >= 0 ? JOBS[me.job]! : undefined;
  return {
    week: view.week,
    hoursUsed: used,
    hoursLeft: Math.max(0, Math.round((WEEK_HOURS - used) * 10) / 10),
    ring: Math.min(1, used / WEEK_HOURS),
    cash: me.cash,
    bank: me.bank,
    seconds:
      view.part === "week" ? Math.ceil(view.timerTicks / TICKS_PER_SECOND) : 0,
    timer:
      view.part === "week"
        ? Math.max(0, Math.min(1, view.timerTicks / view.partTicks))
        : 0,
    goals: goalBars(you),
    done: me.done,
    name: you.name,
    color: colorOf(you.slot),
    notices: news ? [...me.notices] : [],
    tips: suggestions.slice(0, 3).map((tip) => tip.text),
    where: playerLocation(me),
    job: job
      ? `${job.title}, ${EMPLOYERS[job.employer]} · $${me.wage.toFixed(2)}/h`
      : "Unemployed",
    chips: statusChips(me),
    // This week's town event, all week: a hazard warns, an opportunity does not.
    event: {
      label:
        view.economy.event === NO_EVENT
          ? ""
          : eventChip(view.economy.event, view.economy.eventArg),
      warn: view.economy.event === PICKPOCKETS || view.economy.event === FLU,
    },
  };
}
