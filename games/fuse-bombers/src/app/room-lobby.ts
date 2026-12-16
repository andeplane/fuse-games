import QRCode from "qrcode";
import * as ui from "fuse-ui";
import { requestedRoomSlot } from "fuse-ui";
import { BOT_DIFFICULTIES as LEVELS } from "../engine/index.js";
import { MAX_WINS, type Settings } from "../online/game.js";
import type { BombersRuntime } from "../online/runtime.js";
import { seatName } from "../online/names.js";
import type { Model } from "./presenter.js";
import type { Store } from "./session.js";
import { GOAL } from "./controls.js";
import { social, names, link, endpoints } from "./room-environment.js";

const { el, button } = ui;
const after = <T>(list: readonly T[], item: T) =>
  list[(list.indexOf(item) + 1) % list.length]!;

interface RoomLobby {
  store: Store;
  runtime(): BombersRuntime;
  settings(): Settings;
  status: ReturnType<typeof ui.createNotice>;
  code: string;
  solo: boolean;
  party: boolean;
  display: boolean;
}
function updateMembers(
  roster: ReturnType<typeof ui.createRoster>,
  members: Model["members"],
  managerId: string | undefined,
  runtime: RoomLobby["runtime"],
) {
  roster.update(
    members.map((member) => ({
      ...member,
      host: member.id === managerId,
    })),
  );
  for (const [id, row] of roster.entries()) {
    const removable = members.some((m) => m.id === id && m.removable);
    let remove = row.querySelector("button");
    if (removable && !remove) {
      remove = button("×");
      remove.setAttribute("aria-label", "Remove bot");
      remove.onclick = () =>
        runtime().command({ type: "bot", action: "remove", id });
      row.append(remove);
    }
    if (remove) remove.hidden = !removable;
  }
}

export function createRoomLobby({
  store,
  runtime,
  settings,
  status,
  code,
  solo,
  party,
  display,
}: RoomLobby) {
  const nameEntry = ui.createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    buttonText: "JOIN",
    onSubmit: (name) =>
      runtime().command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      }),
  });
  // The host cycles the settings as in the local lobby: rounds to win 1–9; bots easy, normal, hard.
  const lobby = el("section", "", "fb-lobby"),
    roster = ui.createRoster({ emptyText: "No pilots yet" }),
    addBot = button("+ ADD BOT"),
    start = button("START", "fui-button-primary"),
    note = el("p", "", "fui-lobby-note"),
    wins = button(""),
    level = button(""),
    set = (change: Partial<Settings>) =>
      runtime().command({
        type: "settings",
        settings: { ...settings(), ...change },
      });
  addBot.onclick = () =>
    runtime().command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  start.onclick = () => runtime().command({ type: "action", action: "start" });
  wins.onclick = () => set({ wins: (settings().wins % MAX_WINS) + 1 });
  level.onclick = () =>
    set({ difficulty: after(LEVELS, settings().difficulty) });
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates, once the room has taken it.
  const sharedTv = ui.createSharedTvOption({
    className: "fb-tv-option",
    onChange: (shared) => {
      const sent = set({ display: shared });
      if (sent) {
        store.setItem(names.shared, shared ? "1" : "0");
        store.setItem(names.sharedRoom(code), shared ? "1" : "0");
      }
      return sent;
    },
    onOpenScreen: () =>
      window.open(link(`room=${code}&display=1`), "_blank", "noopener"),
  });
  if (!solo && !party)
    lobby.append(
      ui.createInviteCard({
        code,
        link: endpoints.appUrl(`?room=${code}`),
        qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
      }).element,
    );
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
  ui.createRoomLayout({
    autoSeat: !party,
    // Seated already: any open seat is a move, and the gunship's colour follows it.
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat)
        runtime().command({ type: "join", name: ownSeat.name, slot });
    },
    primaryAction: start,
    playerName: () => social.playerName(undefined) ?? undefined,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: lobby,
    roster,
    friends: social.friends,
    capacity: 5,
    join: nameEntry.form,
    addAI: addBot,
    settings: [wins, level, el("p", GOAL)],
    actions: [note],
    actionsInHeader: true,
    status: status.element,
    ...(solo
      ? { compact: true, heading: "Solo match" }
      : { heading: "Room", extras: [sharedTv.element] }),
  });

  function updateShared(next: Model) {
    sharedTv.update(
      settings().display,
      next.host && !display && !solo && next.screen === "lobby",
    );
  }
  function updateRoster(next: Model, managerId: string | undefined) {
    updateMembers(roster, next.members, managerId, runtime);
    addBot.hidden = !next.canAddBot;
    start.hidden = !next.host;
    start.disabled = !next.canStart;
    note.textContent = next.note;
    note.hidden = !next.note;
    wins.textContent = `ROUNDS TO WIN: ${settings().wins}`;
    level.textContent = `BOTS: ${settings().difficulty.toUpperCase()}`;
    wins.disabled = level.disabled = !next.host;
  }
  return {
    lobby,
    nameEntry,
    updateShared,
    updateRoster,
    setSeat(seat: Model["own"]) {
      ownSeat = seat;
    },
  };
}
