import QRCode from "qrcode";
import {
  button,
  createInviteCard,
  createRadioGroup,
  createRoster,
  el,
} from "fuse-ui";
import { MAPS } from "../engine/index.js";
import { DEFAULT_SETTINGS, type Settings } from "../online/index.js";
import { ROLE_LEGEND } from "./solo-seat.js";
import { BOT_LEVELS } from "./presenter.js";
import { type RoomSeatRow } from "./room-model.js";
import type { GameRoom } from "./room.js";
import { party, endpoints, store, names, withFlags } from "./page-services.js";
import { checkbox } from "./preferences.js";

export function createLobbyOptions(game: GameRoom) {
  // Lobby: the shared room layout — invitation and settings on the left, the six numbered seats on the right.
  const lobby = el("section", "", "kf-lobby"),
    roster = createRoster({ emptyText: "Nobody has taken a seat yet" }),
    watchers = el("p", "", "kf-watchers"),
    takeSeat = button("JOIN THE GAME", "kf-take-seat"),
    settingsBox = el("div", "", "kf-settings"),
    settingsLine = el("p", "", "kf-settings-line"),
    start = button("START", "fui-button-primary kf-start"),
    lobbyNote = el("p", "", "fui-lobby-note"),
    tvLink = button("OPEN TV SCREEN", "kf-tv"),
    // What each role does, beside the slots a player is choosing between.
    roleLegend = el("ul", "", "kf-roles");
  roleLegend.append(...ROLE_LEGEND.map((line) => el("li", line)));
  if (!game.access.solo && !party)
    lobby.append(
      createInviteCard({
        code: game.access.code,
        link: endpoints.appUrl(`?room=${game.access.code}`),
        qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
      }).element,
    );
  let settings: Settings = DEFAULT_SETTINGS;
  const change = (patch: Partial<Settings>) =>
    game.network.runtime.command({
      type: "settings",
      settings: { ...settings, ...patch },
    });
  // The seats people hold, as the layout last showed them, and the swap button each row carries.
  const seatRows: readonly RoomSeatRow[] = [];
  const seatActions = new Map<string, HTMLButtonElement>();
  const levelGroup = createRadioGroup({
    legend: "BOTS",
    name: "kf-bots",
    options: BOT_LEVELS,
    selected: settings.botLevel,
    onChange: (botLevel) => change({ botLevel }),
  });
  const mapGroup = createRadioGroup({
    legend: "MAP",
    name: "kf-map",
    options: [
      { value: "0", label: "ROTATE" },
      ...([1, 2, 3] as const).map((id) => ({
        value: String(id),
        label: MAPS[id].name.toUpperCase(),
      })),
    ],
    selected: String(settings.map),
    onChange: (value) => {
      const map = Number(value);
      if (map === 0 || map === 1 || map === 2 || map === 3) change({ map });
    },
  });
  const winsGroup = createRadioGroup({
    legend: "FIRST TO",
    name: "kf-wins",
    options: [1, 2, 3].map((wins) => ({
      value: String(wins),
      label: `${wins} ${wins === 1 ? "WIN" : "WINS"}`,
    })),
    selected: String(settings.wins),
    onChange: (value) => change({ wins: Number(value) }),
  });
  const groups = [
    { group: levelGroup, value: (s: Settings) => s.botLevel },
    { group: mapGroup, value: (s: Settings) => String(s.map) },
    { group: winsGroup, value: (s: Settings) => String(s.wins) },
  ];
  // Shared TV is the room's choice, made in the room: the host turns it on under the invitation and opens the
  // screen beside it. The choice is remembered for the next room this device creates.
  // Between the tick of the box and the room's answer the room still says the old value: the box keeps the host's
  // choice until the room agrees, or a second has passed, rather than flipping back for a few frames.
  let tvWish: { display: boolean; until: number } | undefined;
  const sharedTv = checkbox(
    "Shared TV: phones are the controllers",
    DEFAULT_SETTINGS.display,
    (display) => {
      if (change({ display })) {
        tvWish = { display, until: performance.now() + 1000 };
        store.setItem(names.shared, display ? "1" : "0");
      }
      // Refused (the room is not up yet, or this is no longer the host): the box goes back to what the room has.
      else sharedTvBox.checked = settings.display;
    },
  );
  const sharedTvBox = sharedTv.querySelector("input")!;
  const tvOption = el("div", "", "fui-room-extra kf-tv-option");
  tvOption.append(sharedTv, tvLink);
  tvOption.hidden = true;
  settingsBox.append(...groups.map(({ group }) => group.element));
  start.onclick = () =>
    game.network.runtime.command({ type: "action", action: "start" });
  tvLink.onclick = () =>
    window.open(
      withFlags(endpoints.appUrl(`?room=${game.access.code}&display=1`)),
      "_blank",
    );
  return {
    takeSeat,
    element: lobby,
    start,
    roster,
    settingsBox,
    settingsLine,
    roleLegend,
    watchers,
    lobbyNote,
    tvOption,
    seatRows,
    seatActions,
    groups,
    get settings() {
      return settings;
    },
    set settings(value: typeof settings) {
      settings = value;
    },
    get tvWish() {
      return tvWish;
    },
    set tvWish(value: typeof tvWish) {
      tvWish = value;
    },
    sharedTvBox,
    tvLink,
  };
}
