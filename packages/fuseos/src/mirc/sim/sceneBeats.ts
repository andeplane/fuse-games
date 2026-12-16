import { ircLower } from "../irc/casemap";
import type { Regular } from "./regulars";
import { sceneCandidates } from "./ddrPlayers";
import type { ArrivalPlan } from "./scene";
import { firstMentioned, planArrival } from "./scene";
/**
 * Who answers a channel line. A named person always answers, and when several names are in the text the
 * earliest one does. An unprompted reply, on a 60% roll, stays with someone who has canned lines and is
 * past the cooldown (`rested`). The model conversation has its own timer.
 */
export function reactionSpeaker(
  seated: readonly Regular[],
  text: string,
  random: () => number,
  rested: (regular: Regular) => boolean = () => true,
): Regular | undefined {
  const named = firstMentioned(
    text,
    seated
      .filter((regular) => regular.ai || regular.lines.length > 0)
      .map((regular) => regular.nick),
  );
  const mentioned = named
    ? seated.find((regular) => regular.nick === named)
    : undefined;
  if (mentioned) return mentioned;
  const present = seated.filter(
    (regular) => regular.lines.length > 0 && rested(regular),
  );
  if (present.length === 0 || random() >= 0.6) return undefined;
  return present[Math.floor(random() * present.length)];
}

export type SceneBeat =
  | { kind: "join"; nick: string }
  | { kind: "say"; nick: string; company: string[]; hint: string };

function beatsFor(plan: ArrivalPlan): SceneBeat[] {
  const group = [plan.greeter, plan.joiner, ...plan.others];
  const company = (nick: string) => group.filter((other) => other !== nick);
  const beats: SceneBeat[] = [
    { kind: "join", nick: plan.joiner },
    {
      kind: "say",
      nick: plan.greeter,
      company: company(plan.greeter),
      hint: `Say hei to ${plan.joiner}. One short line, and only to them.`,
    },
    {
      kind: "say",
      nick: plan.joiner,
      company: company(plan.joiner),
      hint: `${plan.greeter} said hei to you. Reply with one short line.`,
    },
  ];
  for (const nick of plan.others)
    beats.push({
      kind: "say",
      nick,
      company: company(nick),
      hint: `You are talking with ${company(nick).join(", ")}. One short line about DDR.`,
    });
  return beats;
}

/** The next hello: a listed player joins, someone says hei, they reply, and it may grow. */
export function nextBeats(
  members: ReadonlyMap<string, { nick: string }>,
  random: () => number,
): SceneBeat[] {
  const weights = new Map(
    sceneCandidates().map((player) => [
      player.nick.toLowerCase(),
      player.weight,
    ]),
  );
  const weight = (nick: string) => weights.get(nick.toLowerCase()) ?? 0;
  const present = [...members.values()]
    .map((member) => ({ nick: member.nick, weight: weight(member.nick) }))
    .filter((player) => player.weight > 0);
  const here = new Set(present.map((player) => player.nick.toLowerCase()));
  const absent = sceneCandidates().filter(
    (player) =>
      !here.has(player.nick.toLowerCase()) &&
      !members.has(ircLower(player.nick)),
  );
  const plan = planArrival(absent, present, random);
  return plan ? beatsFor(plan) : [];
}
