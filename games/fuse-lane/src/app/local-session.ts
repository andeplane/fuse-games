import { createLocalControls } from "./local-controls.js";
import { createPauseSheet } from "./pause-sheet.js";
import { createLocalTour } from "./local-tour.js";
import { createLocalReceipts } from "./local-receipts.js";
import { createLocalClock } from "./local-clock.js";
import { createLocalLifetime } from "./local-lifetime.js";
import type { LocalMatch } from "./local.js";
import type { MenuChoice } from "./menu.js";
interface LocalNavigation {
  menu(): void;
  startLocal(choice: MenuChoice): void;
}
/** Own a single local match and its event handlers until another game starts or the player leaves. */
class LocalSession {
  readonly controls;
  readonly sheet;
  readonly tour;
  readonly receipts;
  readonly clock;
  readonly lifetime;
  forget() {
    leaveLocal = undefined;
  }
  constructor(
    readonly match: LocalMatch,
    readonly resumed: boolean,
    readonly navigation: LocalNavigation,
  ) {
    this.controls = createLocalControls(this);
    this.sheet = createPauseSheet(this);
    this.tour = createLocalTour(this);
    this.receipts = createLocalReceipts(this);
    this.clock = createLocalClock(this);
    this.lifetime = createLocalLifetime(this);
    leaveLocal = this.lifetime.leave;
    this.clock.runtime.start(resumed || document.hidden);
  }
}
export type { LocalSession };
export function createLocalSession(
  match: LocalMatch,
  resumed: boolean,
  navigation: LocalNavigation,
): void {
  leaveLocal?.();
  new LocalSession(match, resumed, navigation);
}

let leaveLocal: (() => void) | undefined;
