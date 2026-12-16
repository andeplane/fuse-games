import { enterSolo } from "fuse-ui";
import { createRoom, validRoomCode } from "fuse-network-fe";
import {
  backOnEscape,
  createGameMenu,
  createLandingCard,
  createSubPage,
  el,
} from "fuse-ui";
import { LEVELS } from "../engine/index.js";
import { LEVEL_CHOICES } from "./presenter.js";
import { bestTime, roomFailure } from "./session.js";
import { clockText } from "../render/hud.js";
import {
  createLevelLeaderboards,
  parseLevelBoardPage,
} from "./level-leaderboards.js";
import type { createPage } from "./page.js";
function levelOptions(
  services: ReturnType<typeof createPage>,
  room: boolean,
  unlocked: number,
) {
  const { store, names } = services;
  return LEVEL_CHOICES.slice(0, unlocked + 1).map((choice) => {
    const option = el("option", `${choice.level + 1} ${choice.title}`);
    option.value = String(choice.level);
    if (!room) {
      const best = bestTime(store, names.best(LEVELS[choice.level]!.id));
      if (best !== undefined) option.append(` · ${clockText(best)}`);
    }
    return option;
  });
}
function bindPicker(services: ReturnType<typeof createPage>) {
  /** A compact native picker with keyboard type-ahead, shared by solo and rooms. */
  function createLevelPicker(
    room: boolean,
    onPick: (level: number | "random") => void,
  ) {
    const element = el("label", "", "ef-level-picker");
    const select = el("select");
    element.append(el("span", room ? "Starting level" : "Level"), select);
    const random = el("option", "Random");
    random.value = "random";
    select.onchange = () =>
      onPick(select.value === "random" ? "random" : Number(select.value));
    let previousUnlock = -1;
    return {
      element,
      update(selected: number | "random", editable: boolean, unlocked: number) {
        if (unlocked !== previousUnlock) {
          previousUnlock = unlocked;
          const options = levelOptions(services, room, unlocked);
          if (!room) options.unshift(random);
          select.replaceChildren(...options);
        }
        select.value = String(
          selected === "random" ? selected : Math.min(selected, unlocked),
        );
        select.disabled = !editable;
      },
    };
  }

  return createLevelPicker;
}

export function setupHome(
  services: ReturnType<typeof createPage>,
  room: (solo: boolean) => void,
) {
  const {
    muted,
    GAME,
    endpoints,
    store,
    names,
    progression,
    unlockedLevel,
    app,
    withFlags,
    coarse,
    soloLevel,
    soloUrl,
    GUIDE,
    header,
  } = services;
  const createLevelPicker = bindPicker(services);
  function landing(): void {
    let level: number | "random" = soloLevel();
    const next = progression.next;
    const card = createLandingCard({
      background: async (host) =>
        (await import("./attract.js")).createAttract(host),
      title: "ELASTO FUSE",
      howToPlay: GUIDE,
      tagline:
        "A springy motorbike, the original 54-level campaign and hundreds of extra tracks. Eat every apple, then touch the flower, and keep your head off the ground. Chase your best times alone, or race up to four friends.",
      soloText: "PLAY SOLO",
      continuePlay:
        next !== undefined && next > 0
          ? {
              label: `Continue · Level ${next + 1}`,
              run: () => {
                menu.dispose();
                enterSolo(window, soloUrl(next), (params) => {
                  services.setQuery(params);
                  room(true);
                });
              },
            }
          : undefined,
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
        location.href = withFlags(endpoints.appUrl(`?room=${room.code}`));
      },
      onSolo: () => {
        if (level !== "random") store.setItem(names.level, String(level));
        menu.dispose();
        enterSolo(window, soloUrl(level), (params) => {
          services.setQuery(params);
          room(true);
        });
      },
      valid: validRoomCode,
      onJoin: (code) => {
        location.href = withFlags(endpoints.appUrl(`?room=${code}`));
      },
    });
    card.menu.addEntry("Leaderboards", () => {
      location.href = withFlags(endpoints.appUrl("?leaderboards"));
    });
    const picker = createLevelPicker(false, (picked) => {
      level = picked;
      picker.update(picked, true, unlockedLevel());
    });
    picker.update(level, true, unlockedLevel());
    const rules = el("section", "", "ef-landing-rules");
    rules.append(
      picker.element,
      el(
        "p",
        "Finish each level to unlock the next. Random can pick any track.",
      ),
    );
    card.solo?.before(rules);
    const back = el("a", "All games", "ef-back");
    back.href = import.meta.env.BASE_URL + (muted ? "?mute" : "");
    const menu = createGameMenu(GUIDE);
    menu.update({ canLobby: false, canLeave: false, touch: coarse() });
    app.replaceChildren(header([back, menu.element]), card.element);
  }

  function leaderboards(): void {
    const board = createLevelLeaderboards({
      levels: LEVEL_CHOICES,
      playHref: (level) =>
        level <= unlockedLevel() ? soloUrl(level) : undefined,
      async load(from, signal) {
        const response = await fetch(
          endpoints.apiUrl(`/api/games/${GAME}/level-times?from=${from}`),
          { signal },
        );
        if (!response.ok) throw new Error("Leaderboard unavailable");
        return parseLevelBoardPage(
          await response.json(),
          from,
          LEVEL_CHOICES.length,
        );
      },
    });
    const page = createSubPage({
      title: "Leaderboards",
      backHref: withFlags(endpoints.appUrl()),
      content: [board.element],
    });
    const menu = createGameMenu(GUIDE);
    menu.update({ canLobby: false, canLeave: false, touch: coarse() });
    app.replaceChildren(header([menu.element]), page.element);
    backOnEscape(page.back);
    window.addEventListener("pagehide", board.dispose, { once: true });
  }

  return { createLevelPicker, leaderboards, landing };
}
