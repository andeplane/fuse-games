import {
  CLASS,
  ENROLL,
  EXTEND,
  HOURS,
  MOVE,
  PAY_ARREARS,
  PAY_RENT,
} from "../game/action-ids.js";
import { RENT } from "../game/data/items.js";
import { COURSES } from "../game/data/jobs.js";
import { PLACES } from "../game/data/places.js";
import { enrollFee, rentPrice } from "../game/economy.js";
import { type FuseLaneView } from "../game/game.js";
import {
  TRIED_EXTENSION,
  homePlace,
  lessonsNeeded,
  type PlayerState,
} from "../game/state.js";
import { type Card, type Section } from "./screen-model.js";
import { actEntry, card, pricedOffer } from "./offers.js";
import { hours, money } from "./labels.js";

export function college(
  view: FuseLaneView,
  me: PlayerState,
  place: number,
): Section[] {
  const need = lessonsNeeded(me);
  const cards = COURSES.map((course, index) => {
    const fee = enrollFee(view.economy, index),
      lessons = me.courses[index]!,
      prereq = course.prereq;
    if (lessons >= 10)
      return card({
        key: `course-${index}`,
        title: course.name,
        detail: "Graduated",
        icon: "ui-education",
        enabled: false,
        note: "Degree earned",
      });
    if (lessons >= 0)
      return card({
        key: `course-${index}`,
        title: `Attend ${course.name}`,
        detail: `Lesson ${lessons + 1} of ${need}`,
        hours: hours(HOURS.class),
        icon: "ui-study",
        entry: actEntry(view, place, CLASS, index),
      });
    const locked = prereq >= 0 && me.courses[prereq]! < 10;
    return card({
      key: `course-${index}`,
      title: `Enroll: ${course.name}`,
      detail: locked
        ? `Needs ${COURSES[prereq]!.name}`
        : `${need} lessons to a degree`,
      price: money(fee),
      icon: "ui-education",
      entry: actEntry(view, place, ENROLL, index),
      ...pricedOffer(me, fee, locked ? "Locked" : ""),
    });
  });
  cards.sort(
    (a, b) =>
      Number(Boolean(b.hours)) - Number(Boolean(a.hours)) ||
      Number(b.enabled) - Number(a.enabled),
  );
  return [
    {
      title: "Courses",
      cards,
      info: "Study books and a laptop each cut one lesson per degree.",
    },
  ];
}

export function keyNest(
  view: FuseLaneView,
  me: PlayerState,
  place: number,
): Section[] {
  const economy = view.economy;
  const cards: Card[] = [];
  const weeks = me.rentWeeks === 0 ? 4 - (view.week % 4) : 4;
  cards.push(
    card({
      key: "pay-rent",
      title: "Pay rent",
      detail: `${weeks} more weeks at ${PLACES[homePlace(me.home)]!.name}`,
      price: money(me.rent),
      icon: "ui-rent",
      entry: actEntry(view, place, PAY_RENT),
      ...pricedOffer(
        me,
        me.rent,
        me.rentWeeks >= 9 ? "Paid far enough ahead" : "",
      ),
    }),
  );
  if (me.rentWeeks === 0)
    cards.push(
      card({
        key: "extend",
        title: "Ask for more time",
        detail: ["Always granted", "75% odds", "50% odds", "25% odds"][
          Math.min(3, Math.max(0, me.rentExt))
        ]!,
        icon: "ui-rent",
        entry: actEntry(view, place, EXTEND),
        enabled: me.rentExt >= 0 && (me.flags & TRIED_EXTENSION) === 0,
        note:
          me.rentExt < 0
            ? "Not after a garnishment"
            : (me.flags & TRIED_EXTENSION) !== 0
              ? "Asked this week"
              : "",
      }),
    );
  if (me.rentOwed > 0)
    cards.push(
      card({
        key: "arrears",
        title: "Pay off arrears",
        detail: "Stops the garnishment",
        price: money(me.rentOwed),
        icon: "ui-rent",
        entry: actEntry(view, place, PAY_ARREARS),
        ...pricedOffer(me, me.rentOwed),
      }),
    );
  for (const home of [0, 1]) {
    if (home === me.home) continue;
    const price = rentPrice(economy, home),
      penalty = view.week < me.leaseEnd ? me.rent : 0;
    cards.push(
      card({
        key: `move-${home}`,
        title: `Move to ${PLACES[homePlace(home)]!.name}`,
        detail: `${money(price)} per 4 weeks, locked for 12${home === 0 ? ". Break-ins happen" : ". Doorman, no break-ins"}${penalty ? `. Lease break fee ${money(penalty)}` : ""}`,
        price: money(price + penalty),
        icon: "ui-rent",
        entry: actEntry(view, place, MOVE, home),
        ...pricedOffer(me, price + penalty),
      }),
    );
  }
  return [
    {
      title: "Your lease",
      info: `Rent ${money(me.rent)} per 4 weeks · ${me.rentWeeks} weeks paid${me.rentOwed ? ` · ${money(me.rentOwed)} owed` : ""}. Base rents ${money(RENT[0])} / ${money(RENT[1])}`,
      cards,
    },
  ];
}
