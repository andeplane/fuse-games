import { EDUCATION, HOUSING } from "./data/economy.js";
import { COURSES, LESSONS } from "./data/jobs.js";
import { COLLEGE, KEYNEST, PLACES } from "./data/places.js";
import { enrollFee, rentPrice } from "./economy.js";
import { randInt } from "./random.js";
import {
  EXTENDED,
  homePlace,
  TRIED_EXTENSION,
  addHappiness,
  hasDegree,
  lessonsNeeded,
  say,
  spendHours,
} from "./state.js";
import { HOURS, MAX_PREPAID } from "./action-ids.js";
import { type Activity, pay } from "./activity.js";

export function enroll(activity: Activity): void {
  const { room, player, place, a } = activity;
  const economy = room.economy;
  const course = COURSES[a];
  if (place !== COLLEGE || !course) return;
  if (player.courses[a]! >= 0)
    return say(player, `You're already enrolled in ${course.name}.`, true);
  if (course.prereq >= 0 && !hasDegree(player, course.prereq))
    return say(
      player,
      `${course.name} needs ${COURSES[course.prereq]!.name} first.`,
      true,
    );
  if (!pay(activity, enrollFee(economy, a), EDUCATION)) return;
  player.courses[a] = 0;
  return say(player, `Enrolled in ${course.name}.`);
}

export function attendClass({ player, place, a }: Activity): void {
  const course = COURSES[a],
    lessons = player.courses[a] ?? -1;
  if (place !== COLLEGE || !course) return;
  if (lessons < 0) return say(player, "Enroll first.", true);
  if (lessons >= LESSONS)
    return say(player, `You already hold ${course.name}.`, true);
  // Study books or a laptop bought late can leave a course already at the
  // (now lower) bar: that counts as done, with no class to sit.
  const caughtUp = lessons >= lessonsNeeded(player);
  if (!caughtUp) {
    player.courses[a] = lessons + 1;
    player.weekClasses++;
    spendHours(player, HOURS.class);
  }
  if (caughtUp || lessons + 1 >= lessonsNeeded(player)) {
    player.courses[a] = LESSONS;
    addHappiness(player, 5);
    player.dep += 5;
    player.eduCredit += 5;
    player.expCredit += 5;
    return say(player, `Graduated: ${course.name}! Hat toss.`);
  }
  return say(
    player,
    `Class done. ${lessonsNeeded(player) - lessons - 1} to go.`,
  );
}

export function payRent(activity: Activity): void {
  const { room, player, place } = activity;
  if (place !== KEYNEST) return;
  if (player.rentWeeks >= MAX_PREPAID - 3)
    return say(
      player,
      `Rent is paid ${player.rentWeeks} weeks ahead. KeyNest won't take more yet.`,
      true,
    );
  const weeks = player.rentWeeks === 0 ? 4 - (room.week % 4) : 4;
  if (!pay(activity, player.rent, HOUSING)) return;
  player.rentWeeks += weeks;
  return say(player, `Rent paid: ${player.rentWeeks} weeks covered.`);
}

export function extend({ room, player, place }: Activity): void {
  if (place !== KEYNEST) return;
  if (player.rentWeeks > 0)
    return say(player, "Your rent is paid. Nothing to extend.", true);
  if ((player.flags & TRIED_EXTENSION) !== 0)
    return say(
      player,
      "You already asked this week. Try again next week.",
      true,
    );
  player.flags |= TRIED_EXTENSION;
  const bar = [0, 3, 6, 9][Math.min(3, player.rentExt)] ?? 12;
  if (player.rentExt >= 0 && randInt(room, 1, 12) > bar) {
    player.rentExt++;
    player.flags |= EXTENDED;
    addHappiness(player, 1);
    return say(player, "Fine. One more week. Don't make it a habit.");
  }
  addHappiness(player, -1);
  return say(player, "No extension. The landlord has spoken.", true);
}

export function payArrears(activity: Activity): void {
  const { player, place } = activity;
  if (place !== KEYNEST || player.rentOwed <= 0) return;
  if (!pay(activity, player.rentOwed, HOUSING)) return;
  player.rentOwed = 0;
  return say(player, "Arrears cleared. KeyNest smiles (briefly).");
}

export function move(activity: Activity): void {
  const { room, player, place, a } = activity;
  const economy = room.economy;
  if (place !== KEYNEST || (a !== 0 && a !== 1)) return;
  if (a === player.home)
    return say(
      player,
      `You already live at ${PLACES[homePlace(a)]!.name}.`,
      true,
    );
  const price = rentPrice(economy, a),
    penalty = room.week < player.leaseEnd ? player.rent : 0;
  if (!pay(activity, price + penalty, HOUSING)) return;
  player.home = a;
  player.rent = price;
  // Rent days are on everyone's 4-week grid; a lease off it fell into arrears with no
  // rent-day notice. The first payment covers at least 4 weeks and runs on to a rent day.
  player.rentWeeks = 4 + ((4 - (room.week % 4)) % 4);
  player.leaseEnd = room.week + 12;
  return say(
    player,
    `Moved to ${PLACES[homePlace(a)]!.name}: $${price} per 4 weeks, locked 12 weeks${penalty ? `, $${penalty} lease break fee` : ""}. ${player.rentWeeks} weeks covered.`,
  );
}
