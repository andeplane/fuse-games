import type { SongRoom } from "./room-screen.js";
import {
  requestedRoomSlot,
  el,
  createRoster,
  button,
  createNameEntry,
} from "fuse-ui";
import { CAPACITY } from "../engine/index.js";
import { SESSION_LENGTHS, type View } from "../online/game.js";
import { seatName } from "../online/names.js";
import { slotColor } from "../render/palette.js";
import { createPlayOptions } from "./options.js";
import { createLobbyAction, createLobbyBar } from "./lobby-bar.js";
import { type Model } from "./presenter.js";
import { createSongLinkButton, songLink } from "./song-link.js";
import {
  endpoints,
  store,
  names,
  social,
  withFlags,
  sfx,
  prefs,
  updatePrefs,
  setText,
} from "./page-services.js";
import { settingsPanel } from "./page-header.js";
import { randomSong, localSong, libraryPicker } from "./song-catalog.js";
import { sessionBlock } from "./room-status.js";
import { showInvitation } from "./room-page.js";

export class RoomLobby {
  private readonly roomApp: SongRoom;
  // Lobby: the invitation and the players on one side, the song select and START on the other.
  settings;

  readonly element;

  private readonly lobbyMain;

  readonly roster;

  readonly addBot;

  readonly lobbyNote;

  private readonly tvLink;

  readonly tvOption;

  private readonly tvLabel;

  private readonly tvToggle;

  readonly inviteCard;

  readonly nameEntry;

  readonly lobbyAction;
  // Beside the song select: every player's own speed, and the host's random song and session.
  readonly options;
  // A link to the room's song, for a friend to try alone. A player's own file has none: it is on this device only.
  /** The level this player's select shows: their own pick, as the room last drew it. */
  private shownChart;

  private readonly share;

  readonly picker;

  private readonly lobbySession;
  // OPTIONS, Settings and START across the room's top; the speeds are behind OPTIONS, never a row in the lobby.
  readonly lobbyBar;

  readonly panel;
  constructor(roomApp: SongRoom) {
    this.roomApp = roomApp;
    this.settings = roomApp.connection.choice;
    this.element = el("section", "", "fm-lobby");
    this.lobbyMain = el("div", "", "fm-panel");
    this.roster = createRoster({
      emptyText: "No players yet",
      removeBot: {
        className: "fm-remove",
        label: "Remove AI rival",
        onRemove: (id) =>
          roomApp.runtime.command({ type: "bot", action: "remove", id }),
      },
    });
    this.addBot = button("+ ADD AI RIVAL", "fm-add-bot");
    this.lobbyNote = el("p", "", "fui-lobby-note");
    this.tvLink = button("OPEN TV SCREEN", "fui-button fm-tv");
    this.tvOption = el("div", "", "fui-room-extra fm-tv-option");
    this.tvLabel = el("label");
    this.tvToggle = el("input");
    // The host's choice for this room, made in the room: phones become the controllers of one shared screen.
    this.tvToggle.type = "checkbox";

    this.tvLabel.append(
      this.tvToggle,
      el("span", "Shared TV: phones are the controllers"),
    );

    this.tvOption.append(this.tvLabel, this.tvLink);

    this.tvOption.hidden = true;

    this.tvToggle.onchange = this.changeDisplay;
    this.inviteCard = showInvitation(roomApp.connection, this.lobbyMain);
    this.nameEntry = createNameEntry({
      normalize: (raw) => seatName(raw) ?? "",
      initial: social.playerName(store.getItem(names.name)) ?? "",
      onInput: (value) => store.setItem(names.name, value),
      buttonText: "JOIN",
      onSubmit: (name) => {
        store.setItem(names.name, name);
        roomApp.runtime.command({
          type: "join",
          name,
          slot: requestedRoomSlot(this.nameEntry.form),
        });
      },
    });

    this.lobbyMain.append(
      el("h2", "PLAYERS", "fui-lobby-title"),
      this.roster.element,
      this.addBot,
    );

    this.addBot.onclick = () =>
      roomApp.runtime.command({
        type: "bot",
        action: "add",
        slot: requestedRoomSlot(this.addBot),
      });
    this.lobbyAction = createLobbyAction(
      document,
      () => roomApp.runtime.command({ type: "action", action: "start" }),
      (ready) => roomApp.runtime.setLobbyReady(ready),
    );

    this.lobbyNote.setAttribute("role", "status");

    this.tvLink.onclick = () =>
      window.open(
        withFlags(
          endpoints.appUrl(`?room=${roomApp.connection.code}&display=1`),
        ),
        "_blank",
      );
    this.options = createPlayOptions({
      document,
      ...(roomApp.connection.solo ? {} : { lengths: SESSION_LENGTHS }),
      onSpeed: (speed) => {
        sfx.blip();
        this.setSpeed(speed);
      },
      onRandomSong: () => {
        const song = randomSong(roomApp.library, this.settings.song);
        if (!song) return;
        sfx.blip();
        roomApp.runtime.command({
          type: "settings",
          settings: { ...this.settings, song },
        });
      },
      onSongs: (songs) => {
        store.setItem(names.songs, String(songs));
        roomApp.runtime.command({
          type: "settings",
          settings: { ...this.settings, songs },
        });
      },
      onOrder: (random) => {
        store.setItem(names.order, random ? "random" : "host");
        roomApp.runtime.command({
          type: "settings",
          settings: { ...this.settings, random },
        });
      },
    });
    this.shownChart = roomApp.connection.choice.chart;
    this.share = createSongLinkButton({
      document,
      link: () =>
        localSong(this.settings.song)
          ? undefined
          : songLink(endpoints.appUrl, this.settings.song, this.shownChart),
    });
    this.picker = libraryPicker(roomApp.library, {
      onSong: (song) => {
        sfx.blip();
        roomApp.runtime.command({
          type: "settings",
          settings: { ...this.settings, song },
        });
      },
      onChart: (chart) => {
        sfx.blip();
        store.setItem(names.chart, String(chart));
        roomApp.runtime.pick(chart);
        // The host's chart is also what a seat without a choice of its own plays, the AI rivals included.
        if (roomApp.connection.viewer.host)
          roomApp.runtime.command({
            type: "settings",
            settings: { ...this.settings, chart },
          });
      },
      onMode: (mode) =>
        roomApp.runtime.command({
          type: "settings",
          settings: { ...this.settings, mode },
        }),
      tools: [this.options.random, this.share.element],
      onPlay: () => {
        if (roomApp.connection.viewer.host) this.lobbyAction.element.click();
      },
    });
    this.lobbySession = sessionBlock();
    this.lobbyBar = createLobbyBar({
      document,
      picker: this.picker.element,
      options: this.options.element,
      session: this.lobbySession.element,
    });

    this.element.append(this.lobbyMain);
    this.panel = settingsPanel(() => {
      this.showOptions();
      roomApp.stage.playMenu.speed(prefs.speed);
    });

    this.lobbyBar.menu.element.hidden = roomApp.connection.display;
  }

  private readonly changeDisplay = () => {
    const sent = this.roomApp.runtime.command({
      type: "settings",
      settings: { ...this.settings, display: this.tvToggle.checked },
    });
    // Refused (the room is not up yet, or this is no longer the host): the box goes back to what the room has.
    if (sent) store.setItem(names.shared, this.tvToggle.checked ? "1" : "0");
    else this.tvToggle.checked = this.settings.display;
  };

  private readonly showOptions = () =>
    this.options.update({
      speed: prefs.speed,
      host: this.roomApp.connection.viewer.host,
      songs: this.settings.songs,
      random: this.settings.random,
    });
  /** This device's own scroll speed, kept: from the lobby, the menu over a song, or the speed keys. */
  readonly setSpeed = (speed: number) => {
    updatePrefs({ ...prefs, speed });
    this.panel.refresh();
    this.showOptions();
    this.roomApp.stage.playMenu.speed(speed);
  };

  renderLobby(next: Model, view: View) {
    const room = next.lobby;
    this.roster.update(
      room.members.map((member) => ({
        id: member.id,
        removableBot: room.removable.includes(member.id),
        slot: member.slot,
        // Alone there is nobody to tell apart from.
        name:
          member.you && !this.roomApp.connection.solo
            ? `${member.name} (you)`
            : member.name,
        color: slotColor(member.slot),
        status: !member.connected
          ? "OFFLINE"
          : member.bot
            ? `AI · ${member.chart}`
            : member.ready
              ? `READY · ${member.chart}`
              : member.chart,
      })),
    );
    this.addBot.hidden = !room.canAddBot;
    this.lobbyAction.update(room.action);
    this.lobbySession.update(room.session);
    this.showOptions();
    setText(this.lobbyNote, room.note);
    this.lobbyNote.hidden = !room.note;
    this.tvOption.hidden = !(
      this.roomApp.connection.viewer.host &&
      !this.roomApp.connection.display &&
      !this.roomApp.connection.solo
    );
    if (this.tvToggle.checked !== view.settings.display)
      this.tvToggle.checked = view.settings.display;
    this.tvLink.hidden = !view.settings.display;
    this.shownChart = next.chart;
    this.picker.update({
      song: view.settings.song,
      chart: next.chart,
      mode: view.settings.mode,
      host: room.editable,
    });
    this.roomApp.layout.roomLayout.update(room.members.length, CAPACITY);
  }
}
