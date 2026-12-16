import type { RiderApp } from "./rider-app.js";
import { createAnnouncementPanel } from "./room-announcement.js";
import { mountArenaPresentation } from "../render/phaser/presentation.js";
import {
  type ThemeDefinition,
  applyThemeProperties,
} from "../render/themes.js";
import { selectedTheme } from "../client/theme-choice.js";
import { node } from "./dom.js";
import { createRiderOptions } from "./player-options.js";
import { ReplayDirector } from "../client/replay.js";
import { createReplayOverlay } from "../client/replay-overlay.js";
import type { AvatarId } from "../engine/avatar-id.js";
import { reportGraphics } from "./analytics.js";
import { sharedAudio } from "./rider-services.js";

const reducedMotion = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;
const FEED_LINES = 4;
const FEED_LIFETIME_MS = 2600;
const SHAKE_DURATION_MS = 220;
export class RiderArena {
  private readonly riderApp: RiderApp;

  canvas;
  renderScope;
  readonly presentation;
  theme: ThemeDefinition;

  readonly audio;
  readonly preferences;
  // Instant replay (ADR 044): presentation only. A controller-only phone has no arena and records nothing.
  readonly replay;
  readonly replayOverlay;
  replayKey;
  reopenRecap;
  readonly powerStatus;
  readonly notice;
  readonly announcer;
  readonly announceAction;
  readonly showAnnouncement;
  readonly feed;
  readonly hud;
  readonly hudWho;
  readonly hudFire;
  readonly hudWins;
  readonly hudRound;
  hudAvatar: AvatarId | undefined;

  readonly touchInput;

  constructor(riderApp: RiderApp) {
    this.riderApp = riderApp;
    this.canvas = node("canvas", "", "online-arena");
    this.renderScope = riderApp.page.code;
    this.presentation = mountArenaPresentation(
      this.canvas,
      (replacement) => {
        this.canvas = replacement;
      },
      reportGraphics,
    );
    this.theme = selectedTheme();
    // Both styles' textures are preloaded by the Phaser arena and every palette is read per frame, so switching needs no reload.
    applyThemeProperties(this.theme);
    this.audio = sharedAudio();
    this.preferences = createRiderOptions(this.audio.mixer, (next) => {
      this.theme = next;
    });
    this.replay = new ReplayDirector();
    this.replayOverlay = createReplayOverlay();

    document.body.append(this.replayOverlay.element);
    this.replayKey = "";
    this.reopenRecap = false;
    this.powerStatus = node("div", "", "online-power-status");

    this.powerStatus.hidden = true;
    this.notice = node("div", "", "online-notice");
    // In-arena moments (countdown, round result, overtime, final) and the elimination feed, shared by desktop, solo and the phone thirds.
    const { announcer, announceAction, showAnnouncement } =
      createAnnouncementPanel(riderApp.page.app);
    this.announcer = announcer;
    this.announceAction = announceAction;
    this.showAnnouncement = showAnnouncement;
    this.feed = node("div", "", "online-feed");

    this.feed.setAttribute("aria-live", "polite");
    this.hud = node("div", "", "mobile-hud");
    this.hudWho = node("span", "", "hud-who");
    this.hudFire = node("span", "", "hud-fire");
    this.hudWins = node("span", "", "hud-wins");
    this.hudRound = node("span", "", "hud-round");

    this.hud.append(this.hudWho, this.hudFire, this.hudWins, this.hudRound);
    this.touchInput =
      navigator.maxTouchPoints > 0 || matchMedia("(pointer: coarse)").matches;
  }

  readonly feedLine = (text: string) => {
    const line = node("span", text);
    this.feed.prepend(line);
    while (this.feed.childElementCount > FEED_LINES)
      this.feed.lastElementChild?.remove();
    setTimeout(() => line.remove(), FEED_LIFETIME_MS);
  };

  readonly shake = () => {
    if (this.riderApp.layout.screen.arenaHidden || reducedMotion()) return;
    this.canvas.animate(
      [
        { transform: "translate(4px,-3px)", filter: "brightness(1.7)" },
        { transform: "translate(-4px,3px)" },
        { transform: "translate(2px,1px)" },
        { transform: "none", filter: "brightness(1)" },
      ],
      { duration: SHAKE_DURATION_MS },
    );
  };
}
