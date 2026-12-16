import {
  requestedRoomSlot,
  createInviteCard,
  createLobbyShell,
  createRoomLayout,
  createRoster,
  el,
} from "fuse-ui";
import type { Frame } from "fuse-netcode";
import type { View } from "../online/game.js";
import { mapsFor } from "../online/maps.js";
import type { FrontRuntime } from "../online/runtime.js";
import { HERO_ROLES, heroPortrait } from "./look.js";
import {
  SIZES,
  TEAMS,
  cycleDifficulty,
  heroCards,
  mapOptions,
  pickHero,
  roomKey,
  slotsOf,
  type SlotView,
} from "./model.js";
import { keys } from "./session.js";
import { link, store, social, teamColor } from "./page.js";
import QRCode from "qrcode";

interface LobbyOptions {
  online: boolean;
  code: string;
  display: boolean;
  lobby: HTMLElement;
  status: HTMLElement;
  runtime: FrontRuntime;
}

export class Lobby {
  private currentLobby: ReturnType<typeof createRoomLayout> | undefined;
  private lobbyKey = "";
  // The seat whose hero the lobby's cards show: this device's, or one the host chose from the team chips.
  private picking = -1;
  // The row's HERO button that opened Settings: it has the focus back when Settings closes.
  private heroOpener: string | undefined;

  constructor(private readonly options: LobbyOptions) {}
  invalidate() {
    this.lobbyKey = "";
  }
  setActive(active: boolean) {
    this.currentLobby?.setActive(active);
  }

  sync(view: Frame<View>) {
    const slots = slotsOf(view, this.options.runtime.self);
    if (!slots.some((s) => s.slot === this.picking))
      this.picking = slots.find((s) => s.self)?.slot ?? 0;
    const key = roomKey(
      view,
      slots,
      this.picking,
      this.options.runtime.creator,
      view.managerId,
    );
    if (key !== this.lobbyKey) {
      this.lobbyKey = key;
      this.renderLobby(view);
    }
  }

  private captureLobbyFocus(openSettings: boolean) {
    const settingsWereOpen =
      openSettings || (this.currentLobby?.settings.open ?? false);
    const focused = document.activeElement;
    const focusedAction =
      focused instanceof HTMLElement && this.options.lobby.contains(focused)
        ? focused.dataset.roomAction
        : undefined;
    const focusedLabel = focused?.getAttribute("aria-label");
    const focusedText = focused?.textContent;
    return { settingsWereOpen, focusedAction, focusedLabel, focusedText };
  }

  private createBattleOptions(view: Frame<View>, host: boolean) {
    const sizes = el("div", "", "ff-sizes");
    for (const size of SIZES) {
      const choice = el("button", `${size}V${size}`, "fui-button");
      choice.classList.toggle("ff-on", view.settings.size === size);
      choice.disabled = !host;
      choice.onclick = () =>
        this.options.runtime.command({
          type: "settings",
          // A picked map too small for the new size goes back to the size's default.
          settings: {
            ...view.settings,
            size,
            map: mapsFor(size).some((m) => m.id === view.settings.map)
              ? view.settings.map
              : null,
          },
        });
      sizes.append(choice);
    }
    // The maps that hold the size; the host's pick, or the size's default, is lit.
    const maps = el("div", "", "ff-sizes ff-maps");
    for (const option of mapOptions(view.settings)) {
      const choice = el("button", option.label, "fui-button");
      choice.classList.toggle("ff-on", option.on);
      choice.disabled = !host;
      choice.onclick = () =>
        this.options.runtime.command({
          type: "settings",
          settings: { ...view.settings, map: option.id },
        });
      maps.append(choice);
    }
    return { sizes, maps };
  }

  private populateTeams(
    view: Frame<View>,
    host: boolean,
    slots: readonly SlotView[],
    teams: HTMLElement,
    pick: (slot: number) => void,
  ) {
    for (const team of [0, 1]) {
      const column = el("div", "", `ff-team ff-t${team}`);
      const seats = el("div", "", "ff-seats");
      column.append(el("h3", `${TEAMS[team]} ARMY`, "ff-team-name"), seats);
      for (const slot of slots.filter(
        (s) =>
          s.team === team &&
          view.seats.some((seat) => !seat.watcher && seat.slot === s.slot),
      )) {
        const chip = el("span", "", "ff-seat");
        const who = slot.self ? "You" : slot.name;
        const name = el("button", `${who} · ${slot.hero}`, "ff-seat-pick");
        name.disabled = !host;
        name.setAttribute("aria-pressed", String(slot.slot === this.picking));
        name.onclick = () => pick(slot.slot);
        chip.classList.toggle("ff-own", slot.self);
        chip.classList.toggle("ff-on", slot.slot === this.picking);
        chip.append(name);
        if (slot.bot && host) {
          const cycle = el("button", "⟳", "ff-cycle");
          cycle.title = "Change difficulty";
          cycle.onclick = () =>
            this.options.runtime.command({
              type: "settings",
              settings: cycleDifficulty(view.settings, slot.slot),
            });
          chip.append(cycle);
        }
        seats.append(chip);
        chip.dataset.slot = String(slot.slot);
      }
      teams.append(column);
    }
  }

  private createJoinControls(
    view: Frame<View>,
    host: boolean,
    slots: readonly SlotView[],
  ) {
    const join = el("form");
    const playerName = el("input");
    playerName.value = social.playerName(store.getItem(keys.name)) ?? "";
    playerName.setAttribute("aria-label", "Your name");
    const joinButton = el("button", "Join");
    joinButton.type = "submit";
    join.append(playerName, joinButton);
    join.hidden = this.options.display || slots.some((s) => s.self);
    join.onsubmit = (event) => {
      event.preventDefault();
      store.setItem(keys.name, playerName.value);
      this.options.runtime.command({
        type: "join",
        name: playerName.value,
        slot: requestedRoomSlot(join),
      });
    };
    const addAI = el("button", "Add AI");
    addAI.hidden = !host || view.seats.length >= 2 * view.settings.size;
    addAI.onclick = () =>
      this.options.runtime.command({
        type: "bot",
        action: "add",
        slot: requestedRoomSlot(addAI),
      });
    return { join, addAI };
  }

  private restoreLobbyFocus(
    layout: ReturnType<typeof createRoomLayout>,
    focus: ReturnType<Lobby["captureLobbyFocus"]>,
  ) {
    const { settingsWereOpen, focusedAction, focusedLabel, focusedText } =
      focus;
    if (settingsWereOpen) {
      layout.settings.showModal();
      const candidates = [
        ...layout.settings.querySelectorAll<HTMLElement>(
          "button, select, input",
        ),
      ];
      const replacement = candidates.find((node) =>
        focusedLabel
          ? node.getAttribute("aria-label") === focusedLabel
          : node.textContent === focusedText,
      );
      replacement?.focus();
    } else if (focusedAction) {
      // The room is rebuilt on every change: a row's button keeps the keyboard's place (an AI's LEVEL cycles).
      [
        ...this.options.lobby.querySelectorAll<HTMLElement>(
          "[data-room-action]",
        ),
      ]
        .find((node) => node.dataset.roomAction === focusedAction)
        ?.focus();
    }
  }

  private addRosterActions(
    view: Frame<View>,
    {
      roster,
      seated,
      slots,
      pick,
    }: {
      roster: ReturnType<typeof createRoster>;
      seated: View["seats"];
      slots: readonly SlotView[];
      pick: (slot: number, openSettings: boolean) => void;
    },
  ) {
    for (const [id, row] of roster.entries()) {
      const seat = seated.find((s) => s.id === id);
      const slot = slots.find((s) => s.slot === seat?.slot);
      if (!slot) continue;
      const tools = el("span", "", "ff-row-tools");
      if (slot.bot) {
        const level = el("button", "LEVEL", "ff-row-action");
        level.setAttribute(
          "aria-label",
          `Change ${slot.name}'s level (${slot.difficulty})`,
        );
        level.dataset.roomAction = `level:${slot.slot}`;
        level.onclick = () =>
          this.options.runtime.command({
            type: "settings",
            settings: cycleDifficulty(view.settings, slot.slot),
          });
        tools.append(level);
      }
      const hero = el("button", "HERO", "ff-row-action");
      hero.setAttribute("aria-label", `Pick ${slot.name}'s hero`);
      hero.dataset.roomAction = `hero:${slot.slot}`;
      hero.onclick = () => {
        this.heroOpener = hero.dataset.roomAction;
        pick(slot.slot, true);
      };
      tools.append(hero);
      row.append(tools);
    }
  }

  private renderLobby(view: Frame<View>, openSettings = false): void {
    const focus = this.captureLobbyFocus(openSettings);
    const host = this.options.runtime.creator || this.options.runtime.solo;
    const { sizes, maps } = this.createBattleOptions(view, host);
    // Settings: team panels of seat chips; the host clicks a chip to pick that seat's hero on the cards under them.
    const teams = el("div", "", "ff-teams");
    const slots = slotsOf(view, this.options.runtime.self);
    // The host looks at another seat's hero: the room is redrawn for it now, and not again by the next frame.
    const pick = (slot: number, openSettings = false) => {
      this.picking = slot;
      this.lobbyKey = roomKey(
        view,
        slots,
        this.picking,
        this.options.runtime.creator,
        view.managerId,
      );
      this.renderLobby(view, openSettings);
    };
    this.populateTeams(view, host, slots, teams, pick);
    // The room's players: the shared roster, each seat with its hero's face, its hero as the status and HOST on
    // whoever holds START. The host's HERO opens Settings on that seat's cards; an AI's level cycles in place.
    const faces = new Map<string, SlotView>();
    const roster = createRoster({
      emptyText: "Nobody has joined yet",
      avatar: (key) => {
        const face = faces.get(key);
        return face ? heroPortrait(face.hero, face.team) : el("span");
      },
    });
    const seated = view.seats.filter((seat) => !seat.watcher);
    const title = (word: string) => word[0]!.toUpperCase() + word.slice(1);
    const start = el("button", "START", "fui-button-primary");
    start.onclick = () =>
      this.options.runtime.command({ type: "action", action: "start" });
    const note = el(
      "p",
      host ? "" : "Waiting for the host to start…",
      "ff-room-note",
    );
    note.hidden = host;
    const shell = createLobbyShell({
      label: `Room ${this.options.code}`,
      intro: [
        el("h2", "BATTLE SIZE", "fui-lobby-title"),
        sizes,
        el("h2", "MAP", "fui-lobby-title"),
        maps,
      ],
      ...(this.options.online
        ? {
            invite: createInviteCard({
              code: this.options.code,
              link: link(`?room=${this.options.code}`),
              qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 300 }),
            }).element,
          }
        : {}),
      roster: roster.element,
      footer: [note],
    });
    this.options.lobby.replaceChildren(shell.element);
    const { join, addAI } = this.createJoinControls(view, host, slots);
    const ownSeat = view.seats.find(
      (seat) => seat.id === this.options.runtime.self && !seat.watcher,
    );
    const layout = createRoomLayout({
      // Seated already: any open seat is a move, and the army and the hero are the seat's.
      ownSlot: () => ownSeat?.slot,
      onMove: (slot) => {
        if (ownSeat)
          this.options.runtime.command({
            type: "join",
            name: ownSeat.name,
            slot,
          });
      },
      primaryAction: host ? start : undefined,
      slotColor: (slot) => teamColor(slot % 2),
      slotLabel: (slot) => `${slot % 2 ? "Blue" : "Red"} · Slot ${slot + 1}`,
      background: async (host) =>
        (await import("./attract.js")).createAttract(host),
      element: shell.element,
      roster,
      capacity: 2 * view.settings.size,
      join,
      layout: "configuration",
      modes: [sizes],
      playerName: () => social.playerName(undefined) ?? undefined,
      addAI,
      settings: [
        maps,
        el("h2", "Heroes"),
        teams,
        this.heroPicker(view, slots, host),
      ],
      actions: [note],
      actionsInHeader: true,
      heading: "Room",
      status: this.options.status,
      friends: social.friends,
    });
    layout.update(
      view.seats.filter((seat) => !seat.watcher).length,
      2 * view.settings.size,
      view.seats.filter((seat) => !seat.watcher).map((seat) => seat.slot),
    );
    // The layout seats the roster's rows as they change: the players go in once it exists.
    roster.update(
      seated.flatMap((seat) => {
        const slot = slots.find((s) => s.slot === seat.slot);
        if (!slot) return [];
        const face = `${slot.hero}:${slot.team}`;
        faces.set(face, slot);
        return [
          {
            id: seat.id,
            slot: seat.slot,
            name: slot.self ? `${slot.name} (you)` : slot.name,
            // An AI's name already says its level.
            status: title(slot.hero),
            color: teamColor(slot.team),
            avatar: face,
            host: seat.id === view.managerId,
          },
        ];
      }),
    );
    if (host) this.addRosterActions(view, { roster, seated, slots, pick });
    this.currentLobby = layout;
    // Settings closed: its cards are this device's seat again, and a row's HERO that opened it has the focus back.
    layout.settings.addEventListener("close", () => {
      const opener = this.heroOpener;
      this.heroOpener = undefined;
      const own = slots.find((s) => s.self)?.slot ?? 0;
      const redrawn = this.picking !== own;
      if (redrawn) pick(own);
      if (opener)
        [
          ...this.options.lobby.querySelectorAll<HTMLElement>(
            "[data-room-action]",
          ),
        ]
          .find((node) => node.dataset.roomAction === opener)
          ?.focus();
      else if (redrawn)
        this.options.lobby
          .querySelector<HTMLElement>(".fui-room-configure")
          ?.focus();
    });
    this.restoreLobbyFocus(layout, focus);
  }
  /** The picking seat's hero cards, its hero lit; the host picks by clicking one (each hero once a team). */
  private heroPicker(
    view: View,
    slots: readonly SlotView[],
    host: boolean,
  ): HTMLElement {
    const seat = slots.find((s) => s.slot === this.picking);
    const row = el("div", "", "ff-heroes");
    for (const card of heroCards(slots, this.picking)) {
      const choice = el("button", "", `ff-hero ff-${card.state}`);
      const words = el("span", "", "ff-hero-words");
      const status = {
        mine: seat?.self ? "Your pick" : `${seat?.name ?? ""}'s pick`,
        taken: `Taken by ${card.by}`,
        free: "Available",
      }[card.state];
      words.append(
        el("b", card.kind.toUpperCase()),
        el("span", HERO_ROLES[card.kind], "ff-role"),
        el("small", status),
      );
      choice.append(heroPortrait(card.kind, seat?.team ?? 0), words);
      choice.setAttribute("aria-pressed", String(card.state === "mine"));
      choice.disabled = !host || card.state === "taken";
      choice.onclick = () =>
        this.options.runtime.command({
          type: "settings",
          settings: pickHero(view.settings, this.picking, card.kind),
        });
      row.append(choice);
    }
    return row;
  }
}
