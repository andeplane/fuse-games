/**
 * The run's HUD: seconds left, a bar that shrinks with them, the swarm count, and a "+1.5s" flyout when a swarm buys
 * time. The last stretch warns with a warmer colour plus outlined digits and a striped bar, so it reads without hue;
 * its pulse is off under reduced motion. Writes the DOM only when a shown value changes.
 */

export interface HudState {
  remainingMs: number;
  capMs: number;
  swarms: number;
  /** A new `key` shows "+{ms}s" next to the timer for a moment. */
  bonus?: { key: number; ms: number };
  warn: boolean;
  reducedMotion: boolean;
  layout: "top" | "side";
}

export interface Hud {
  element: HTMLElement;
  update(state: HudState): void;
}

/** Tenths of a second, rounded up so the clock shows 0.0 only when time is out. */
export function formatSeconds(ms: number): string {
  return (Math.ceil(Math.max(0, ms) / 100) / 10).toFixed(1);
}

export function formatBonus(ms: number): string {
  const seconds = Math.round(ms / 100) / 10;
  return `+${Number.isInteger(seconds) ? seconds.toFixed(0) : seconds.toFixed(1)}s`;
}

export function createHud(): Hud {
  const element = document.createElement("div");
  element.className = "ffr-hud";
  element.dataset.layout = "top";

  const timer = document.createElement("div");
  timer.className = "ffr-hud-timer";
  const time = document.createElement("span");
  time.className = "ffr-hud-time";
  time.setAttribute("role", "timer");
  time.setAttribute("aria-label", "Seconds left");
  const bonus = document.createElement("span");
  bonus.className = "ffr-hud-bonus";
  bonus.setAttribute("aria-hidden", "true");
  timer.append(time, bonus);

  const bar = document.createElement("div");
  bar.className = "ffr-hud-bar";
  bar.setAttribute("aria-hidden", "true");
  const fill = document.createElement("div");
  fill.className = "ffr-hud-fill";
  bar.append(fill);

  const swarms = document.createElement("div");
  swarms.className = "ffr-hud-swarms";
  const label = document.createElement("span");
  label.className = "ffr-hud-label";
  label.textContent = "SWARMS";
  const count = document.createElement("span");
  count.className = "ffr-hud-count";
  swarms.append(label, count);

  element.append(timer, bar, swarms);

  let shownTime = "";
  let shownFill = -1;
  let shownSwarms = -1;
  let shownBonusKey: number | undefined;
  let primed = false;
  let shownWarn: boolean | undefined;
  let shownReduced: boolean | undefined;
  let shownLayout = "";

  return {
    element,
    update(state) {
      const text = formatSeconds(state.remainingMs);
      if (text !== shownTime) {
        time.textContent = text;
        shownTime = text;
      }
      const fraction =
        state.capMs > 0
          ? Math.min(1, Math.max(0, state.remainingMs / state.capMs))
          : 0;
      const rounded = Math.round(fraction * 1000) / 1000;
      if (rounded !== shownFill) {
        fill.style.transform = `scaleX(${rounded})`;
        shownFill = rounded;
      }
      if (state.swarms !== shownSwarms) {
        count.textContent = String(state.swarms);
        shownSwarms = state.swarms;
      }
      if (state.warn !== shownWarn) {
        element.classList.toggle("is-warn", state.warn);
        shownWarn = state.warn;
      }
      if (state.reducedMotion !== shownReduced) {
        element.classList.toggle("is-still", state.reducedMotion);
        shownReduced = state.reducedMotion;
      }
      if (state.layout !== shownLayout) {
        element.dataset.layout = state.layout;
        shownLayout = state.layout;
      }
      const key = state.bonus?.key;
      if (!primed) {
        // The first update is the state on arrival (a fresh run or a recovered one), not a new swarm: no flyout.
        primed = true;
        shownBonusKey = key;
      } else if (state.bonus && key !== shownBonusKey) {
        shownBonusKey = key;
        if (state.bonus.ms > 0) {
          bonus.textContent = formatBonus(state.bonus.ms);
          bonus.classList.remove("is-shown");
          // Restart the CSS animation for back-to-back swarms.
          void bonus.offsetWidth;
          bonus.classList.add("is-shown");
        }
      }
    },
  };
}
