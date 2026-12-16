import QRCode from "qrcode";
import { HERO_KINDS, type HeroKind } from "../engine/index.js";
import { type View } from "../online/game.js";
import { HEROES, type Model } from "./presenter.js";
import {
  endpoints,
  store,
  names,
  withFlags,
  setText,
  storedHero,
} from "./page-services.js";
import { badge, keyHelp } from "./page-header.js";
import type { RoomPage } from "./room-page.js";
import {
  requestedRoomSlot,
  button,
  createInviteCard,
  createPicker,
  createRoster,
  createSharedTvOption,
  el,
} from "fuse-ui";

export function createLobby(page: RoomPage) {
  const { display, code, solo, joinLink } = page;
  // The lobby: who is here and which hero each plays; this device's pick, and the host's START.
  const lobby = el("section", "", "fa-lobby"),
    lobbyMain = el("div", "", "fa-panel"),
    lobbySide = el("aside", "", "fa-panel fa-side"),
    roster = createRoster({
      emptyText: "No heroes yet",
      avatar: badge,
      removeBot: {
        className: "fa-remove",
        onRemove: (id) =>
          page.runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    blurb = el("p", "", "fa-blurb"),
    lobbyNote = el("p", "", "fui-lobby-note"),
    addBot = button("+ BOT", "fa-add-bot"),
    start = button("START", "fui-button-primary fa-start");
  const picker = createPicker<HeroKind>({
    legend: "CHOOSE YOUR HERO",
    choices: HERO_KINDS.map((id) => ({ id, label: HEROES[id].name })),
    selected: storedHero(),
    dataKey: "hero",
    art: badge,
    onPick(hero) {
      store.setItem(names.hero, hero);
      // Seated, the room decides: the pick shows until the seat's hero answers, then the seat's hero shows, whether
      // or not this pick landed.
      if (page.model?.seated && page.runtime.pick(hero))
        page.pending.pick(hero, page.tick);
    },
  });
  if (!solo)
    lobbyMain.append(
      createInviteCard({
        code,
        link: joinLink,
        qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
      }).element,
    );
  // Shared TV is the room's choice, made in the room: the game on a TV (this room's `?display=1` page), every
  // seat's phone its controller. The choice is kept only once the room has taken it, and this browser offers it to
  // the next room it creates.
  const sharedTv = createSharedTvOption({
    className: "fa-tv-option",
    onChange: (display) => {
      const sent = page.runtime.command({
        type: "settings",
        settings: { display },
      });
      if (sent) store.setItem(names.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(
        withFlags(endpoints.appUrl(`?room=${code}&display=1`)),
        "_blank",
      ),
  });
  // The host seats bot companions (solo too), each playing its seat's hero, and removes them before setting out.
  addBot.onclick = () =>
    page.runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  lobbyMain.append(
    el("h2", "HEROES", "fui-lobby-title"),
    roster.element,
    addBot,
  );
  lobbySide.append(picker.element, blurb, lobbyNote, start, keyHelp());
  lobby.append(lobbyMain, lobbySide);
  start.onclick = () =>
    page.runtime.command({ type: "action", action: "start" });

  function showLobbyRoster(next: Model, view: View) {
    roster.update(
      next.members.map((member) => ({
        id: member.id,
        removableBot: next.removable.includes(member.id),
        slot: member.slot,
        name: member.name,
        color: member.color,
        status: member.status,
        avatar: member.hero ?? undefined,
      })),
    );
    addBot.hidden = !next.canAddBot;
    // A seat shows the hero the room gave it (this device's own pick until the room answers); before a seat, the one
    // this browser will join with.
    const hero =
      page.pending.shown(next.hero, next.canPick, view.logTick) ?? storedHero();
    picker.sync(hero);
    picker.element.disabled = next.seated && !next.canPick;
    picker.element.hidden = blurb.hidden = display;
    setText(blurb, `${HEROES[hero].name}: ${HEROES[hero].blurb}`);
    start.hidden = !next.showStart;
    start.disabled = !next.canStart;
  }

  return {
    lobby,
    roster,
    picker,
    blurb,
    addBot,
    start,
    sharedTv,
    lobbyNote,
    showLobbyRoster,
  };
}
