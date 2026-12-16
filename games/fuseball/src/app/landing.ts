import { enterSolo } from "fuse-ui";
import { createRoom, validRoomCode } from "fuse-network-fe";
import { createGameMenu, createLandingCard, el } from "fuse-ui";
import { RANDOM } from "../engine/index.js";
import { settingsFor } from "../online/game.js";
import { roomFailure } from "./session.js";
import {
  chosenMap,
  chosenSeed,
  chosenSize,
  withFlags,
  endpoints,
  GAME,
  store,
  names,
  mapKey,
  seedKey,
  sizeKey,
  muted,
  coarse,
  app,
  setQuery,
} from "./page-services.js";
import { GUIDE, header } from "./game-header.js";
import {
  createMapPicker,
  createModePicker,
  createSeedPicker,
} from "./arena-settings.js";

export function landing(room: (solo: boolean) => void): void {
  let selectedMap = chosenMap(),
    selectedSeed = chosenSeed(),
    selectedSize = chosenSize();
  const solo = () =>
    withFlags(
      endpoints.appUrl(
        `?solo=1&map=${selectedMap}${selectedMap === RANDOM ? `&seed=${selectedSeed}` : ""}${selectedSize > 1 ? `&size=${selectedSize}` : ""}`,
      ),
    );
  const card = createLandingCard({
    settingsScope: "room",
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSEBALL",
    howToPlay: GUIDE,
    tagline:
      "A neon ball game for two to six: a duel, 2 v 2 or 3 v 3. Knock the ball into the goal in your own colour to score and zap the other side. Air-jump as often as you like: every one leaves a bubble that bumps the ball away. First to three wins.",
    soloText: "PLAY SOLO WITH BOTS",
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      store.setItem(mapKey, selectedMap);
      store.setItem(seedKey, String(selectedSeed));
      store.setItem(sizeKey, String(selectedSize));
      location.href = withFlags(endpoints.appUrl(`?room=${room.code}`));
    },
    onSolo: () => {
      menu.dispose();
      enterSolo(window, solo(), (params) => {
        setQuery(params);
        room(true);
      });
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = withFlags(endpoints.appUrl(`?room=${code}`));
    },
  });
  const picker = createMapPicker((id) => {
    selectedMap = id;
    store.setItem(mapKey, id);
    picker.update(id, true, selectedSeed);
    seeds.update(id, selectedSeed, true);
  });
  const modes = createModePicker((size) => {
    const next = settingsFor(
      {
        display: false,
        mapId: selectedMap,
        seed: selectedMap === RANDOM ? selectedSeed : 0,
        size: selectedSize,
      },
      size,
    );
    selectedSize = next.size;
    selectedMap = next.mapId;
    store.setItem(sizeKey, String(next.size));
    store.setItem(mapKey, next.mapId);
    modes.update(next.size, true);
    picker.update(next.mapId, true, selectedSeed);
    seeds.update(next.mapId, selectedSeed, true);
  });
  modes.update(selectedSize, true);
  const seeds = createSeedPicker((seed) => {
    selectedSeed = seed;
    store.setItem(seedKey, String(seed));
    picker.update(selectedMap, true, seed);
    seeds.update(selectedMap, seed, true);
  });
  picker.update(selectedMap, true, selectedSeed);
  seeds.update(selectedMap, selectedSeed, true);
  const arena = el("section", "", "fb-landing-arena");
  arena.append(
    el("h2", "MODE", "fui-lobby-title"),
    modes.element,
    el("h2", "ARENA", "fui-lobby-title"),
    picker.element,
    seeds.element,
  );
  card.menu.addSettings(arena);
  const back = el("a", "All games", "fb-back");
  back.href = import.meta.env.BASE_URL + (muted ? "?mute" : "");
  const menu = createGameMenu(GUIDE);
  menu.update({ canLobby: false, canLeave: false, touch: coarse() });
  app.replaceChildren(header([back, menu.element]), card.element);
}
