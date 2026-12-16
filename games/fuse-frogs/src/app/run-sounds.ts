import { type FrogsModel } from "./presenter.js";
import { sounds } from "./page.js";
import type { FrogRoom } from "./room-ui.js";

export function runSounds({ display, pauseClock }: FrogRoom) {
  /** What the sounds last heard, so each plays once per change. */
  let heard = { match: "", swarms: 0, countdown: 0, second: 0, done: false };
  const listen = (model: FrogsModel, matchId: string) => {
    const own = model.own;
    if (matchId !== heard.match) {
      heard = {
        match: matchId,
        swarms: own?.swarms ?? 0,
        countdown: model.countdown,
        second: 0,
        done: own?.done ?? false,
      };
      return;
    }
    if (model.countdown !== heard.countdown) {
      if (model.countdown > 0) sounds.count();
      else if (model.live) sounds.go();
      heard.countdown = model.countdown;
    }
    if (!own || display) return;
    if (own.swarms > heard.swarms) sounds.clear(own.swarms);
    heard.swarms = own.swarms;
    const second = own.warn ? Math.ceil(own.remainingMs / 1000) : 0;
    if (second && second !== heard.second && !pauseClock.paused) sounds.warn();
    heard.second = second;
    if (own.done && !heard.done) sounds.over();
    heard.done = own.done;
  };
  return listen;
}
