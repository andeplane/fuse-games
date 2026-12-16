import type { RiderApp } from "./rider-app.js";
import { createRoomRoster } from "./room-roster.js";
import { appUrl } from "./endpoints.js";
import { createControllerLayoutSetting } from "../client/controller-layout.js";
import { node } from "./dom.js";
import { createDialogRegistry, type RoomDialogId } from "./dialogs/registry.js";
import QRCode from "qrcode";
import {
  createInviteCard,
  createLobbyShell,
  createControllerRow,
} from "fuse-ui";
import { createRiderRoundControls } from "./round-controls.js";
import { storage } from "./rider-services.js";

export class RiderLobby {
  private readonly lobbyHeading;
  private readonly joinLink;
  readonly qrCard;
  readonly rosterView;
  readonly roster;
  readonly lobbyRoster;
  private readonly lobbyRiders;
  private readonly lobbyCount;
  readonly lobbyWatchers;
  readonly rosterEntries;
  private readonly lobbyShell;
  readonly sharedLobby;
  readonly lobbyFooter;
  readonly controls;
  readonly leftButton;
  readonly fireButton;
  readonly rightButton;
  readonly fireLabel;
  fireArtwork;
  private readonly arcadeHeader;
  readonly arcadeIdentity;
  readonly arcadeConnection;
  readonly controllerLayoutSetting;
  readonly hostControls;
  startLabel;
  readonly start;
  readonly reset;
  readonly settingsButton;
  readonly share;
  readonly addAI;
  readonly readyButton;
  readonly primaryPlay;
  // Which side of the room this device is on, beside READY rather than at the end of its roster row: the two are the
  // same kind of choice — what this device is doing here — and a row's buttons read as things done to that rider.
  readonly switchButton;
  readonly controllerRematch;
  readonly controllerReadyCount;
  readonly help;
  // Who this device is riding as: name, head and colour. They live with READY and the side switch rather than up in
  // the header, where they sat among the room's own controls (RADIO, SETTINGS, LEADERBOARD) and read as more of the
  // same page furniture. Everything a rider decides about itself is now in one place, at the point where it says it
  // is ready — which is also the moment all of it stops being changeable.
  readonly riderControls;
  readonly avatarButton;
  // Colour sits beside the avatar and follows the same rule: a lobby choice, gone once the round starts.
  readonly colorButton;
  // And the name, which nothing asks for before the seat any more: the room is where a rider settles all three.
  readonly nameButton;
  // Every menu is its own dialog (dialogs/*), and which one is open is the registry's state: never read from a
  // dialog's title, classes or contents. They sit where the one shared dialog used to, right after the phone HUD.
  readonly dialogs;
  // Every countdown teaches the controls on this device; this follows shared round state rather than a local timer.
  readonly roundControls;
  readonly scoreboard;
  readonly footer;

  constructor(riderApp: RiderApp) {
    this.lobbyHeading = node("h1");

    this.lobbyHeading.append(
      "SCAN.",
      node("br"),
      "STEER.",
      node("br"),
      "SURVIVE.",
    );
    this.joinLink = new URL(
      appUrl(`?room=${riderApp.page.code}`),
      location.origin,
    ).href;
    // The link lives next to the QR so a rider who cannot scan can still be handed the room: one tap copies it, and the label reports back.
    const { element: qrCard } = createInviteCard({
      code: riderApp.page.code,
      link: this.joinLink,
      showLink: !riderApp.page.party && !riderApp.page.solo,
      ...(riderApp.page.party || riderApp.page.solo
        ? {}
        : { qr: (link: string) => QRCode.toDataURL(link) }),
      classes: {
        root: "room-qr-card",
        qr: "",
        caption: "",
        code: "shared-room-code",
        link: "room-qr-link",
        url: "room-qr-url",
        copy: "room-qr-copy",
      },
    });
    this.qrCard = qrCard;

    this.qrCard.hidden = !!riderApp.page.party || riderApp.page.solo;
    this.rosterView = createRoomRoster({
      command: (cmd) => riderApp.network.runtime.command(cmd),
      local: (id) =>
        !!riderApp.page.localPlayers &&
        riderApp.network.runtime.localPlayerIds.includes(id),
    });

    const {
      roster,
      lobbyRoster,
      lobbyRiders,
      lobbyCount,
      lobbyWatchers,
      rosterEntries,
    } = this.rosterView;
    this.roster = roster;
    this.lobbyRoster = lobbyRoster;
    this.lobbyRiders = lobbyRiders;
    this.lobbyCount = lobbyCount;
    this.lobbyWatchers = lobbyWatchers;
    this.rosterEntries = rosterEntries;
    this.lobbyShell = createLobbyShell({
      intro: [
        node("p", "PHONE PARTY // 2–8 RIDERS", "room-eyebrow"),
        this.lobbyHeading,
        node(
          "p",
          "Pick your avatar. Grab your phone. Carve neon trails and blow up your friends’ plans.",
          "room-intro",
        ),
        node("p", "STEER  ◀ ▶     HOLD · AIM · RELEASE", "room-howto"),
      ],
      invite: this.qrCard,
      roster: this.lobbyRiders,
      footer: [this.lobbyCount],
      classes: {
        root: "shared-lobby room-lobby",
        intro: "room-lobby-copy",
        footer: "room-lobby-footer",
      },
    });
    this.sharedLobby = this.lobbyShell.element;
    this.lobbyFooter = this.lobbyShell.footer!;

    this.sharedLobby.hidden = true;
    // Pointer and keyboard input bind to these buttons through ControllerPointerBindings, not the row's own handlers.
    const {
      element: controls,
      buttons: [leftButton, fireButton, rightButton],
    } = createControllerRow({
      className: "online-controls",
      buttons: [
        { label: "◀", keys: "ArrowLeft A", title: "Steer left (ArrowLeft A)" },
        {
          label: "HOLD TO FIRE",
          keys: "Space",
          title: "Hold to charge, release to fire (Space)",
        },
        {
          label: "▶",
          keys: "ArrowRight D",
          title: "Steer right (ArrowRight D)",
        },
      ],
    });
    this.controls = controls;
    this.leftButton = leftButton;
    this.fireButton = fireButton;
    this.rightButton = rightButton;

    this.labelLocalKeys(riderApp);
    this.leftButton.classList.add("pad-left");

    this.rightButton.classList.add("pad-right");

    this.fireButton.classList.add("pad-bomb");

    this.leftButton.setAttribute("aria-label", "Steer left");

    this.rightButton.setAttribute("aria-label", "Steer right");
    this.fireLabel = node("span", "HOLD TO FIRE", "pad-feedback");

    this.fireButton.replaceChildren(this.fireLabel);
    this.fireArtwork = "";
    this.arcadeHeader = node("div", "", "arcade-header");
    this.arcadeIdentity = node("strong", "YOU", "arcade-identity");
    this.arcadeConnection = node("span", "Connecting…", "arcade-connection");

    this.arcadeHeader.append(this.arcadeIdentity, this.arcadeConnection);

    riderApp.page.app.append(this.arcadeHeader);
    this.controllerLayoutSetting = createControllerLayoutSetting(
      riderApp.page.app,
      storage,
      () => riderApp.input.clearControls(),
    );
    this.hostControls = node("div", "", "online-host");
    this.startLabel = "START RACE";
    this.start = node("button", this.startLabel);
    this.reset = node("button", "BACK TO LOBBY");
    this.settingsButton = node("button");
    this.share = node("button", "TV VIEW");
    this.addAI = node("button", "ADD AI");
    this.readyButton = node("button", "READY");
    this.primaryPlay = node("div", "", "room-primary-play");

    this.readyButton.type = "button";
    // The room's main action, in the header's primary colour like every game's START.
    this.readyButton.className = "room-ready-button fui-button-primary";

    this.start.classList.add("fui-button-primary");

    this.readyButton.hidden = true;
    this.switchButton = node("button", "", "room-switch");

    this.switchButton.type = "button";

    this.switchButton.hidden = true;

    this.hostControls.append(
      this.readyButton,
      this.switchButton,
      this.start,
      this.reset,
      this.settingsButton,
      this.share,
      this.addAI,
    );
    this.controllerRematch = node("section", "", "controller-rematch");

    this.controllerRematch.hidden = true;

    this.controllerRematch.setAttribute("aria-label", "Ready for another race");
    this.controllerReadyCount = node("p", "", "controller-ready-count");

    this.controllerReadyCount.setAttribute("role", "status");

    this.controllerRematch.append(
      node("h2", "MATCH COMPLETE"),
      this.controllerReadyCount,
    );

    riderApp.page.app.append(this.controllerRematch);
    this.help = node("button", "?", "desktop-help");

    this.help.setAttribute("aria-label", "Keyboard controls");

    this.help.title = "Keyboard controls";
    this.riderControls = node("div", "", "room-rider-controls");
    this.avatarButton = node("button", "AVATAR");
    this.colorButton = node("button", "COLOUR");
    this.nameButton = node("button", "NAME");

    for (const button of [this.nameButton, this.avatarButton, this.colorButton])
      button.type = "button";

    this.riderControls.append(
      this.nameButton,
      this.avatarButton,
      this.colorButton,
    );

    this.riderControls.hidden = true;

    this.switchButton.before(this.riderControls);

    riderApp.entry.header.append(riderApp.entry.menu, this.help);
    this.dialogs = createDialogRegistry<RoomDialogId>();
    this.roundControls = createRiderRoundControls();
    this.scoreboard = node("div", "", "online-scoreboard");

    this.scoreboard.append(riderApp.arena.notice, this.roster);
    this.footer = node("footer", "", "online-footer");

    this.footer.append(this.controls, this.hostControls);
    // A joiner's card is built around rather than over. Its original reason has gone — nobody types a name into it on
    // the way in any more (#132), because an arriving device is seated without one — but it is still the screen a
    // kicked or refused device lands on, so it keeps its place rather than being rebuilt under one.
    // `header`, `booting` and `joinPanel` are app's only children here; nothing else attaches before this point.
    if (riderApp.page.role === "joiner") {
      riderApp.entry.header.after(
        riderApp.arena.canvas,
        this.sharedLobby,
        this.scoreboard,
      );
      riderApp.entry.joinPanel.after(
        this.footer,
        this.roundControls.element,
        riderApp.arena.announcer,
        riderApp.arena.feed,
        riderApp.arena.hud,
      );
    } else
      riderApp.page.app.replaceChildren(
        riderApp.entry.header,
        riderApp.entry.booting,
        riderApp.arena.canvas,
        this.sharedLobby,
        this.scoreboard,
        riderApp.entry.joinPanel,
        this.footer,
        this.roundControls.element,
        riderApp.arena.announcer,
        riderApp.arena.feed,
        riderApp.arena.hud,
      );

    riderApp.page.app.append(riderApp.arena.powerStatus);
  }

  private labelLocalKeys(riderApp: RiderApp) {
    if (riderApp.page.localPlayers) {
      for (const [button, control, title] of [
        [this.leftButton, "left", "Steer left"],
        [this.rightButton, "right", "Steer right"],
        [this.fireButton, "bomb", "Hold to charge, release to fire"],
      ] as const) {
        const key = riderApp.page.localPlayers[0]?.keys?.[control]?.replace(
          /^(Key|Digit)/,
          "",
        );
        if (key) button.setAttribute("aria-keyshortcuts", key);
        else button.removeAttribute("aria-keyshortcuts");
        button.title = key ? `${title} (${key})` : title;
      }
    }
  }
}
