import { createRoom, validRoomCode } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { LocalMatch } from "./local.js";
import { LocalRuntime } from "./local-runtime.js";
import {
  chooseSetup,
  createMenu,
  rememberPlayed,
  type MenuChoice,
} from "./menu.js";
import { createOnlineSheet } from "./online-menu.js";
import { roomFailure } from "./session.js";
import { store, app, art, names, endpoints, GAME } from "./page-services.js";
import { header } from "./page-header.js";
import { cityPicture } from "./city-picture.js";
import { createLocalSession } from "./local-session.js";
export function local(match: LocalMatch, resumed = false): void {
  createLocalSession(match, resumed, { menu, startLocal });
}

// ---- the menu --------------------------------------------------------------------------------------------------

function summary(match: LocalMatch): string {
  const room = match.room,
    seats = [...room.seats.values()].filter((seat) => !seat.watcher);
  const people = seats.filter((seat) => !seat.bot).map((seat) => seat.name),
    bots = seats.length - people.length;
  return `Week ${room.week} · ${people.join(", ")}${bots ? ` vs ${bots} AI` : ""}`;
}

export function menu(): void {
  const saved = LocalRuntime.saved(store);
  app.replaceChildren(
    header([], true),
    createMenu({
      art,
      store,
      ...(saved ? { saved: summary(saved) } : {}),
      onStart: (choice) => startLocal(choice),
      onResume: () => {
        const match = LocalRuntime.saved(store);
        if (match) local(match, true);
        else menu();
      },
      onDiscard: () => LocalRuntime.forget(store),
      online: {
        sheet: createOnlineSheet({
          store,
          keys: names,
          valid: validRoomCode,
          async onCreate() {
            const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
              (error: unknown) => {
                throw new Error(
                  roomFailure(
                    error instanceof Error ? error.message : String(error),
                  ),
                );
              },
            );
            store.setItem(names.host(room.code), room.token);
            location.href = endpoints.appUrl(`?room=${room.code}`);
          },
          onJoin: (code) => {
            location.href = endpoints.appUrl(`?room=${code}`);
          },
        }),
        mode: store.getItem(names.mode) === "online" ? "online" : "local",
        onMode: (mode) => store.setItem(names.mode, mode),
      },
    }),
  );
  app.querySelector(".fl-hero")?.append(cityPicture());
  window.scrollTo(0, 0);
}

// ---- a match on this device ------------------------------------------------------------------------------------

const seed = () => `lane-${uuid().slice(0, 12)}`;
export function startLocal(choice: MenuChoice): void {
  const match = LocalMatch.create(chooseSetup(choice, seed()));
  rememberPlayed(store, match.room.matchId, choice);
  local(match);
}
