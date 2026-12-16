import { createRoom, validRoomCode } from "fuse-network-fe";
import { createGameMenu, createLandingCard, el } from "fuse-ui";
import { type Library } from "../engine/index.js";
import { LIBRARY } from "../songs.js";
import { createOptionsMenu, createPlayOptions } from "./options.js";
import { roomFailure } from "./session.js";
import { createSongLinkButton, songLink, songQuery } from "./song-link.js";
import {
  GAME,
  BASE,
  endpoints,
  store,
  names,
  muted,
  app,
  audio,
  sfx,
  prefs,
  withFlags,
  coarse,
  PAGE_KEYS,
  modifierHeld,
  updatePrefs,
} from "./page-services.js";
import { guide, header, settingsPanel } from "./page-header.js";
import {
  CUSTOM,
  type Choice,
  useLibrary,
  chosen,
  remember,
  randomSong,
  createPreview,
  libraryPicker,
  onAudioChange,
} from "./song-catalog.js";
import { openTiming, songHighscores, timing } from "./subpages.js";
import { enterRoom } from "./room-screen.js";
import { ownSimfile } from "./own-simfile.js";

/**
 * The address bar follows the select: while it is open the page's address is a link to the selected song and
 * level, to copy as it is, and the front door's own address once it is closed. Replaced, never pushed: turning
 * the carousel leaves no trail for Back to walk.
 */
function updateAddress(selecting: boolean, choice: Choice) {
  // Whatever else the page was opened with (its flags, `latency`) stays as it was written.
  const kept = location.search
    .slice(1)
    .split("&")
    .filter((part) => part && !/^(song|chart)(=|$)/.test(part));
  const parts = selecting
    ? [songQuery(choice.song, choice.chart).slice(1), ...kept]
    : kept;
  const url = endpoints.appUrl(parts.length ? `?${parts.join("&")}` : "");
  if (url !== location.href) history.replaceState(history.state, "", url);
}
function editing(target: EventTarget | null) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}
function selectionKeyboard(
  picker: ReturnType<typeof libraryPicker>,
  busy: () => boolean,
  overlay: () => boolean,
) {
  /** The select sits in the menu's own dialog: only another one on top takes the keys away. */
  const otherDialogOpen = () =>
    [...document.querySelectorAll("dialog[open]")].some(
      (dialog) => !dialog.contains(picker.element),
    );
  return (event: KeyboardEvent) => {
    if (
      busy() ||
      modifierHeld(event) ||
      !picker.element.isConnected ||
      picker.element.offsetParent === null ||
      otherDialogOpen() ||
      // The speeds are open over the select: their keys are not the carousel's.
      overlay() ||
      editing(event.target)
    )
      return;
    // Tab stays the browser's: the picker is one stop among the page's controls.
    if (!PAGE_KEYS.has(event.code) && picker.key(event.code))
      event.preventDefault();
  };
}
async function createLobby(leave: () => void, enter: () => void) {
  const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
    (error: unknown) => {
      throw new Error(
        roomFailure(error instanceof Error ? error.message : String(error)),
      );
    },
  );
  store.setItem(names.host(room.code), room.token);
  // Into the room without leaving the page: the menu's music plays on into the lobby.
  const url = withFlags(endpoints.appUrl(`?room=${room.code}`));
  leave();
  history.pushState(null, "", url);
  window.addEventListener("popstate", () => location.reload());
  audio.unlock();
  try {
    enter();
  } catch {
    // The landing is gone and the room did not come up: the room's own address starts it afresh.
    location.href = url;
  }
}
function landing(): void {
  useLibrary(LIBRARY);
  const library = LIBRARY;
  let choice = chosen(library);
  const preview = createPreview(library);
  // A solo select: this player's speed and a random song. Sessions are a room's.
  const options = createPlayOptions({
    document,
    onSpeed: (speed) => {
      sfx.blip();
      updatePrefs({ ...prefs, speed });
      settings.refresh();
      showOptions();
    },
    onRandomSong: () => {
      const song = randomSong(library, choice.song);
      if (song) show({ ...choice, song });
    },
  });
  const share = createSongLinkButton({
    document,
    link: () => songLink(endpoints.appUrl, choice.song, choice.chart),
  });
  const picker = libraryPicker(library, {
    onSong: (song) => show({ ...choice, song }),
    onChart: (chart) => show({ ...choice, chart }),
    onMode: (mode) => show({ ...choice, mode }),
    tools: [options.random, share.element],
    onPlay: () => {
      leaveLanding();
      startSolo(library, choice);
    },
  });
  const show = (next: Choice) => {
    if (next.song !== choice.song || next.chart !== choice.chart) sfx.blip();
    choice = next;
    remember(choice);
    picker.update({ ...choice, host: true });
    preview.show(choice.song);
    address();
  };
  const address = () => {
    const selecting =
      card.menu.dialog.open && card.menu.dialog.contains(picker.element);
    updateAddress(selecting, choice);
  };
  const showOptions = () =>
    options.update({
      speed: prefs.speed,
      host: true,
      songs: 1,
      random: false,
    });
  /** `keepMusic`: the room that opens next plays the same preview on, without a gap. */
  const leaveLanding = (keepMusic = false) => {
    onAudioChange(undefined);
    if (!keepMusic) preview.stop();
    share.dispose();
    card.menu.dialog.removeEventListener("close", address);
    optionsMenu.dispose();
    settings.dispose();
    card.menu.dispose();
    menu.dispose();
    document.removeEventListener("keydown", onKey);
  };
  // PLAY and OPTIONS stay in the dialog's bar beside CLOSE: the select under them scrolls, they do not.
  const optionsMenu = createOptionsMenu({
    document,
    content: [options.element],
  });
  const card = createLandingCard({
    soloInBar: true,
    soloActions: [optionsMenu.element],
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSEMANIA",
    howToPlay: guide,
    tagline:
      "Four arrows, one beat. Play the whole Fuse soundtrack at four levels, chase a perfect score alone, or battle up to four friends with power-ups that bend, hide and booby-trap their arrows.",
    soloText: "PLAY",
    onCreate: () =>
      createLobby(
        () => leaveLanding(true),
        () => enterRoom("room", library, choice, preview),
      ),
    onSolo: () => {
      leaveLanding();
      startSolo(library, choice);
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = withFlags(endpoints.appUrl(`?room=${code}`));
    },
  });
  // The Timing screen is on the front door: lining the game up with a device is not a setting to dig for.
  card.menu.addEntry("Sync timing", () => {
    leaveLanding();
    openTiming();
  });
  card.menu.addEntry("Song highscores", () => {
    leaveLanding();
    history.pushState(null, "", withFlags(endpoints.appUrl("?highscores")));
    window.addEventListener("popstate", () => location.reload());
    songHighscores();
  });

  const own = ownSimfile((library) => {
    leaveLanding();
    startSolo(library, {
      song: CUSTOM,
      chart: choice.chart,
      mode: choice.mode,
    });
  });
  const select = el("section", "", "fm-landing-select");
  select.append(picker.element);
  card.soloDetails.append(select, own);
  // A select that is opened again starts with the speeds put away.
  card.menu.dialog.addEventListener("close", () => optionsMenu.close());
  card.menu.dialog.addEventListener("close", address);
  // After the menu's own handler has opened the select.
  card.menu.singlePlayer.addEventListener("click", address);
  card.solo?.classList.add("fui-button-primary", "fm-solo-play");
  const settings = settingsPanel(() => {
    showOptions();
  });
  const onKey = selectionKeyboard(
    picker,
    () => settings.busy,
    () => !optionsMenu.panel.hidden || menu.isOpen(),
  );
  document.addEventListener("keydown", onKey);
  const allGames = el("a", "All games", "fm-all-games");
  allGames.href = BASE + (muted ? "?mute" : "");
  const menu = createGameMenu(guide());
  menu.update({ canLobby: false, canLeave: false, touch: coarse() });
  app.replaceChildren(
    header([allGames, menu.element], () => settings),
    card.element,
  );
  picker.update({ ...choice, host: true });
  showOptions();
  preview.show(choice.song);
  onAudioChange(() => picker.update({ ...choice, host: true }));
  // A link to a song opens the select on it: the friend it was sent to sees the song, with PLAY beside it.
  if (new URLSearchParams(location.search).has("song"))
    card.menu.singlePlayer.click();
}

/** From the menu into a solo song without leaving the page, so the click that asked for it is what lets sound out. */
function startSolo(library: Library, choice: Choice): void {
  remember(choice);
  const song = choice.song === CUSTOM ? "" : `&song=${choice.song}`;
  history.pushState(
    null,
    "",
    withFlags(
      endpoints.appUrl(
        `?solo=1${song}&chart=${choice.chart}&mode=${choice.mode}`,
      ),
    ),
  );
  window.addEventListener("popstate", () => location.reload());
  audio.unlock();
  enterRoom("solo", library, choice);
}

export function openPage() {
  const query = new URLSearchParams(location.search);
  if (query.has("timing") || query.has("sync")) timing();
  else if (query.has("highscores")) songHighscores();
  else if (query.get("solo") === "1") enterRoom("solo", LIBRARY);
  else if (query.has("room")) enterRoom("room", LIBRARY);
  else landing();
}
