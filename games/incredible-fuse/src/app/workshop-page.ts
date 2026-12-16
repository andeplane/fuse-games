import { createEndpoints, createRoom, validRoomCode } from "fuse-network-fe";
import {
  createAppPortal,
  createLandingCard,
  createTopBar,
  el,
  enterSolo,
} from "fuse-ui";
import { gamePagePath } from "fuse-ui/game-path";
import { createPlayMetrics, startGameAnalytics } from "fuse-ui/play-metrics";
import { createGameSocial } from "fuse-ui/social";
import { incredibleFuseGame } from "../game/index.js";
import { FREE_WORKSHOP, getPuzzle, PUZZLES } from "../game/machine.js";
import { createAttract } from "./attract.js";
import { localWorkshopPicker } from "./local-workshop.js";
import { keys, roomFailure, safeStore } from "./session.js";

export const GAME = incredibleFuseGame.id;
export const TITLE = "The Incredible Fuse";
const analytics = startGameAnalytics(GAME);
export const observePlay = createPlayMetrics(analytics.track, () =>
  performance.now(),
);
export const endpoints = createEndpoints(
  {
    basePath: import.meta.env.BASE_URL + gamePagePath(GAME),
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
  },
  location.origin,
);
export const social = createGameSocial({
  gameId: GAME,
  base: import.meta.env.BASE_URL,
  apiOrigin: import.meta.env.VITE_API_ORIGIN,
  document,
  window,
  fetch: (input, init) => fetch(input, init),
  track: analytics.track,
});
export const store = safeStore(() => localStorage);
export const names = keys(GAME);
export const app = document.querySelector<HTMLElement>("#app")!;
export let query = new URLSearchParams(location.search);
export const help = {
  goal: "Arrange the spare parts so the running machine reaches the puzzle’s goal. In a room, everyone works on the same machine. Rewind a run to keep editing.",
  controls: [
    {
      keys: "Click / drag",
      action:
        "Choose a spare part and place it on the bench. Select a placed part to move it.",
    },
    {
      keys: "Arrows / Enter",
      action:
        "On the board, move the cursor and place or select a part. Hold Shift for fine adjustments.",
    },
    {
      keys: "R / F / Delete",
      action: "Rotate, flip or remove the selected part.",
    },
    {
      keys: "Attach wire / belt / rope",
      action:
        "Select one part, choose an attachment, then select the other part. Select a connected part to detach the link.",
    },
    { keys: "Cmd/Ctrl + Z", action: "Undo the most recent edit." },
    {
      keys: "Space",
      action: "Run or rewind the machine while the board is focused.",
    },
  ],
  touchControls: [
    { keys: "Tap", action: "Pick a spare part and tap the board to place it." },
    {
      keys: "Drag",
      action: "Move a placed part, or select it and tap its destination.",
    },
    {
      keys: "Rotate / Flip / Remove / Undo",
      action: "Change the selected part or undo an edit.",
    },
    {
      keys: "Attach wire / belt / rope",
      action: "Tap a part, choose its attachment, then tap the other part.",
    },
    {
      keys: "Run machine / Rewind",
      action: "Test your machine and return to the workbench.",
    },
  ],
};

export function pageUrl(params: Record<string, string> = {}) {
  const next = new URLSearchParams(params);
  if (query.has("mute")) next.set("mute", "");
  return endpoints.appUrl(next.size ? "?" + next.toString() : "");
}

export function header(extra: HTMLElement[] = []) {
  const bar = el("header", "", "machine-header");
  const brand = el("a", TITLE, "machine-brand");
  brand.href = pageUrl();
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  bar.append(portal.element, brand, social.element(), ...extra);
  return createTopBar({ element: bar, gameId: GAME });
}

export function puzzleChoice(initial: number) {
  const label = el("label", "Puzzle", "machine-puzzle-choice");
  const select = el("select");
  select.setAttribute("aria-label", "Puzzle");
  const goal = el("small");
  [...PUZZLES, getPuzzle(FREE_WORKSHOP)].forEach((puzzle, index) => {
    const option = el(
      "option",
      index === FREE_WORKSHOP ? puzzle.title : index + 1 + ". " + puzzle.title,
    );
    option.value = String(index);
    select.append(option);
  });
  function update(index: number) {
    select.value = String(index);
    goal.textContent = getPuzzle(index).goal;
  }
  select.addEventListener("change", () => update(select.selectedIndex));
  update(initial);
  label.append(select, goal);
  return { element: label, select, update };
}

export function landing(workshop: () => void) {
  const choice = puzzleChoice(0);
  const card = createLandingCard({
    title: TITLE,
    tagline:
      "One goal. A bench full of spare parts. Build the chain reaction that makes it work.",
    howToPlay: help,
    background: createAttract,
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      location.href = pageUrl({ room: room.code });
    },
    soloText: "Start puzzle",
    soloInBar: true,
    onSolo: () => {
      enterSolo(
        window,
        pageUrl({ solo: "1", puzzle: choice.select.value }),
        (params) => {
          query = params;
          workshop();
        },
      );
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = pageUrl({ room: code });
    },
  });
  card.soloDetails.append(
    choice.element,
    localWorkshopPicker({
      onOpen: () => {
        location.href = pageUrl({
          solo: "1",
          puzzle: String(FREE_WORKSHOP),
          local: "1",
        });
      },
    }),
  );
  choice.select.addEventListener("change", () => {
    if (card.solo)
      card.solo.textContent =
        choice.select.selectedIndex === FREE_WORKSHOP
          ? "Open workshop"
          : "Start puzzle";
  });
  app.replaceChildren(header(), card.element);
}
