import { backOnEscape, createBackButton, createPageHeader } from "./back.js";
import {
  labelSettingsAction,
  settingsLabel,
  type SettingsScope,
} from "./settings-actions.js";
import { menuKeys } from "./menu-keys.js";
import { button, el } from "./dom.js";
import { createDialog } from "./dialog.js";
import { mountAttract, type AttractFactory } from "./attract.js";
import { createHowToPlay, type HowToPlayOptions } from "./how-to-play.js";

export const VIBE_CODING_GANG = [
  "Anders Hafreager",
  "Anders Ullnæss",
  "Andreas Hennie",
  "Andreas Solbrå",
  "Åsmund Eldhuset",
  "Richard Rørmark",
  "Sindre Aarsaether",
] as const;

export interface MainMenuOptions {
  background?: AttractFactory;
  title: string;
  description?: string;
  /** A game's lobby form, or an ordered set of Play actions for a launcher. */
  play: HTMLElement | [HTMLButtonElement, ...HTMLButtonElement[]];
  howToPlay?: readonly Node[] | HowToPlayOptions | (() => HowToPlayOptions);
  settings?: readonly Node[];
  /** Host room invokes the game's existing room-creation command. */
  onPlay?: () => Promise<void> | void;
  continuePlay?: { label: string; run(): void };
  onSinglePlayer?: () => Promise<void> | void;
  singlePlayerContent?: readonly Node[] | (() => readonly Node[]);
  /**
   * What starts the single-player game, and anything that goes with it: shown in the dialog's bar beside CLOSE
   * while the single-player details are open, so it stays in reach however far the details scroll.
   */
  singlePlayerActions?: readonly Node[];
  onJoinRoom?: () => void;
  joinContent?: readonly Node[];
  /** Existing shared-screen or local hosting preferences, without another default action. */
  extraPlayActions?: readonly HTMLButtonElement[];
  hostingOptions?: HTMLElement;
  onHowToPlay?: () => void;
  onSettings?: () => void;
  /** Landing settings configure the next room. Device preferences belong in the top bar. */
  settingsScope?: SettingsScope;
  document?: Document;
}

function createHostingOptions(
  options: MainMenuOptions,
  doc: Document,
  choices: HTMLElement,
) {
  const hosting = el("details", "", "fui-play-hosting", doc);
  hosting.append(el("summary", "Hosting options", "", doc));
  if (options.hostingOptions) hosting.append(options.hostingOptions);
  hosting.hidden = true;
  const HostingObserver = doc.defaultView?.MutationObserver;
  if (HostingObserver && options.hostingOptions)
    new HostingObserver(() => {
      hosting.hidden = choices.hidden || options.hostingOptions!.hidden;
    }).observe(options.hostingOptions, {
      attributes: true,
      attributeFilter: ["hidden"],
    });
  return hosting;
}
function createMenuHelp(options: MainMenuOptions, doc: Document) {
  const help = el("div", "", "fui-menu-help", doc);
  const helpOptions =
    typeof options.howToPlay === "function"
      ? options.howToPlay()
      : options.howToPlay;
  help.append(
    ...(helpOptions && !Array.isArray(helpOptions)
      ? [
          createHowToPlay({
            ...(helpOptions as HowToPlayOptions),
            document: doc,
          }),
        ]
      : ((helpOptions as readonly Node[] | undefined) ?? [
          el(
            "p",
            options.description ??
              "Choose Play, join a slot, then start the game with your friends.",
            "",
            doc,
          ),
        ])),
  );
  return help;
}
function menuContent(
  options: MainMenuOptions,
  doc: Document,
  form: readonly Node[],
  play: HTMLElement,
) {
  const help = createMenuHelp(options, doc);
  const settings = el("div", "", "fui-menu-settings", doc);
  const dialog = createDialog({ title: options.title, document: doc });
  dialog.dialog.classList.add("fui-menu-dialog");
  const parking = el("div", "", "fui-menu-parking", doc);
  parking.hidden = true;
  const owned = new Set<Node>([
    ...form,
    help,
    settings,
    ...(typeof options.singlePlayerContent === "function"
      ? []
      : (options.singlePlayerContent ?? [])),
    ...(options.joinContent ?? []),
  ]);
  const singlePlayerContent = () =>
    typeof options.singlePlayerContent === "function"
      ? options.singlePlayerContent()
      : (options.singlePlayerContent ?? []);
  parking.append(...owned);
  const barActions = options.singlePlayerActions ?? [];
  const park = () => {
    for (const node of barActions) parking.append(node);
    for (const node of Array.from(dialog.body.childNodes)) {
      if (owned.has(node)) parking.append(node);
      else node.remove();
    }
  };
  let returnFocus: HTMLElement = play;
  dialog.dialog.addEventListener("close", () => {
    park();
    returnFocus.focus();
  });
  const open = (name: string, nodes: readonly Node[]) => {
    park();
    dialog.show({ title: name, content: nodes });
  };
  return {
    help,
    settings,
    dialog,
    parking,
    owned,
    singlePlayerContent,
    barActions,
    open,
    setReturnFocus: (element: HTMLElement) => {
      returnFocus = element;
    },
  };
}
function menuBackground(
  options: MainMenuOptions,
  element: HTMLElement,
  releaseEscape: () => void,
  releaseKeys: () => void,
) {
  let backgroundActive = false,
    stopBackground = () => {};
  const startBackground = () => {
    if (backgroundActive || !options.background) return;
    element.querySelector(".fui-attract")?.remove();
    element.querySelector(".fui-attract-toggle")?.remove();
    backgroundActive = true;
    stopBackground = mountAttract(element, options.background);
  };
  const dispose = () => {
    backgroundActive = false;
    stopBackground();
    releaseEscape();
    releaseKeys();
  };
  // Solo and Continue can replace this page from a button handler. Let
  // rooms composed offscreen claim the scene before releasing its old owner.
  element.addEventListener("click", () => {
    if (!element.isConnected) queueMicrotask(dispose);
  });
  startBackground();
  return { dispose, startBackground };
}
type PlayControls = {
  doc: Document;
  form: HTMLElement[];
  singlePlayer: HTMLButtonElement;
  hostRoom: HTMLButtonElement;
  joinRoom: HTMLButtonElement;
  back: HTMLButtonElement;
  extra: readonly HTMLButtonElement[];
  error: HTMLElement;
  markPrimary: () => HTMLElement;
  pending: boolean;
};
function playRunner(
  options: MainMenuOptions,
  controls: PlayControls,
  singlePlayerContent: ReturnType<typeof menuContent>["singlePlayerContent"],
) {
  const { singlePlayer, hostRoom, joinRoom, back, extra, error, markPrimary } =
    controls;
  return async (
    action: () => Promise<void> | void,
    trigger: HTMLButtonElement,
    { pendingLabel, label }: { pendingLabel: string; label: string },
  ) => {
    if (trigger.disabled) return;
    controls.pending = true;
    for (const choice of [singlePlayer, hostRoom, joinRoom, back, ...extra])
      choice.disabled = true;
    trigger.textContent = pendingLabel;
    error.textContent = "";
    try {
      await action();
    } catch (failure) {
      error.textContent =
        failure instanceof Error ? failure.message : String(failure);
    } finally {
      controls.pending = false;
      for (const choice of [singlePlayer, hostRoom, joinRoom, back, ...extra])
        choice.disabled = false;
      singlePlayer.disabled =
        !options.onSinglePlayer && !singlePlayerContent().length;
      trigger.textContent = label;
      markPrimary();
    }
  };
}
function bindPlayChoices(
  options: MainMenuOptions,
  controls: PlayControls,
  {
    owned,
    open,
    dialog,
    setReturnFocus,
    barActions,
    singlePlayerContent,
  }: ReturnType<typeof menuContent>,
) {
  const { doc, form, hostRoom, joinRoom, singlePlayer } = controls;
  const run = playRunner(options, controls, singlePlayerContent);
  hostRoom.onclick = () => {
    setReturnFocus(hostRoom);
    if (options.onPlay)
      void run(options.onPlay, hostRoom, {
        pendingLabel: "Creating room…",
        label: "Host room",
      });
    else open("Host room", form);
  };
  singlePlayer.disabled =
    !options.onSinglePlayer && !singlePlayerContent().length;
  if (singlePlayer.disabled)
    singlePlayer.title = "This game has no single-player mode.";
  singlePlayer.onclick = () => {
    setReturnFocus(singlePlayer);
    const content = singlePlayerContent();
    if (content.length) {
      content.forEach((node) => owned.add(node));
      open("Single player", content);
      dialog.actions.append(...barActions);
      // Enter right after opening plays: the action that starts the game is the last in the bar.
      const start = barActions[barActions.length - 1];
      if (start instanceof (doc.defaultView?.HTMLElement ?? HTMLElement))
        start.focus();
    } else if (options.onSinglePlayer)
      void run(options.onSinglePlayer, singlePlayer, {
        pendingLabel: "Starting…",
        label: "Single player",
      });
  };
  joinRoom.onclick = () => {
    setReturnFocus(joinRoom);
    if (options.onJoinRoom) options.onJoinRoom();
    else {
      open("Join room", options.joinContent ?? form);
      // The room code is what this page is for: typing starts at once, with Back still one Tab or Escape away.
      dialog.body
        .querySelector<HTMLElement>("input:not([disabled]):not([type=hidden])")
        ?.focus();
    }
  };
}
/** One front door for every game. Game rules, room creation and attract scenes stay game-owned. */
export function createMainMenu(options: MainMenuOptions) {
  const owner = Array.isArray(options.play) ? options.play[0] : options.play;
  const doc = options.document ?? owner.ownerDocument;
  const form = Array.isArray(options.play) ? [] : [options.play];
  const element = el("section", "", "fui-main-menu", doc);
  const home = el("div", "", "fui-main-menu-home", doc);
  const actions = el("div", "", "fui-main-menu-actions", doc);
  const title = el("h1", options.title, "fui-main-menu-title", doc);
  const description = el(
    "p",
    options.description ?? "",
    "fui-main-menu-description",
    doc,
  );
  const navigation = el("nav", "", "fui-main-menu-nav", doc);
  navigation.setAttribute("aria-label", `${options.title} main menu`);
  const resume = options.continuePlay;
  const play = button("Play", "fui-menu-primary", doc);
  const how = button("How to play", "", doc);
  const about = button("About", "", doc);
  const scope = options.settingsScope ?? "room";
  const settingsButton = button("", "", doc);
  labelSettingsAction(settingsButton, scope);
  const choices = el("nav", "", "fui-main-menu-nav fui-play-menu", doc);
  choices.setAttribute("aria-label", "Choose how to play");
  choices.hidden = true;
  const singlePlayer = button("Single player", "", doc);
  const hostRoom = button("Host room", "", doc);
  const joinRoom = button("Join room", "", doc);
  const extra = options.extraPlayActions ?? [];
  const playActions = Array.isArray(options.play)
    ? options.play
    : [singlePlayer, hostRoom, joinRoom];
  choices.append(...playActions, ...extra);
  // Back is the page's top-left control, as in every dialog; its bar keeps its place on the front door, where
  // there is nowhere to go back to, so the menu under it does not move between the two.
  const back = createBackButton({
    className: "fui-play-menu-back",
    document: doc,
  });
  const head = createPageHeader({ back, document: doc });
  head.element.hidden = true;
  const hosting = createHostingOptions(options, doc, choices);
  const error = el("p", "", "fui-menu-error", doc);
  error.setAttribute("role", "alert");
  const content = menuContent(options, doc, form, play);
  const { help, settings, dialog, parking, open, setReturnFocus } = content;
  /** The first choice that can be taken is the page's primary action: it lands where Play was, at Play's size. */
  const markPrimary = () => {
    const first = playActions.find((choice) => !choice.disabled) ?? back;
    for (const choice of playActions)
      choice.classList.toggle("fui-menu-primary", choice === first);
    return first;
  };
  const showPlayMenu = () => {
    navigation.hidden = true;
    choices.hidden = false;
    head.element.hidden = false;
    hosting.hidden = !options.hostingOptions || options.hostingOptions.hidden;
    markPrimary().focus();
  };
  const showMainMenu = () => {
    navigation.hidden = false;
    choices.hidden = true;
    head.element.hidden = true;
    hosting.hidden = true;
    error.textContent = "";
    play.focus();
  };
  play.onclick = showPlayMenu;
  back.onclick = showMainMenu;
  const controls = {
    doc,
    form,
    singlePlayer,
    hostRoom,
    joinRoom,
    back,
    extra,
    error,
    markPrimary,
    pending: false,
  };
  const releaseEscape = backOnEscape(back, {
    enabled: () => !controls.pending,
    document: doc,
  });
  // The arrows walk whichever column is showing: the front door's or Play's.
  const releaseKeys = menuKeys(actions, {
    items: () => [
      ...navigation.querySelectorAll<HTMLElement>(":scope > button"),
      ...choices.querySelectorAll<HTMLElement>(":scope > button"),
    ],
    enabled: () => !controls.pending,
    document: doc,
  });
  bindPlayChoices(options, controls, content);
  how.onclick = () => {
    setReturnFocus(how);
    if (typeof options.howToPlay === "function")
      help.replaceChildren(
        createHowToPlay({ ...options.howToPlay(), document: doc }),
      );
    options.onHowToPlay ? options.onHowToPlay() : open("How to play", [help]);
  };
  about.onclick = () => {
    setReturnFocus(about);
    const credits = el("div", "", "fui-menu-credits", doc);
    credits.append(el("p", "Made by the vibe coding gang", "", doc));
    const names = el("ul", "", "", doc);
    for (const name of VIBE_CODING_GANG) names.append(el("li", name, "", doc));
    credits.append(names);
    open("About", [credits]);
  };
  settingsButton.onclick = () => {
    setReturnFocus(settingsButton);
    options.onSettings
      ? options.onSettings()
      : open(settingsLabel(scope), [settings]);
  };
  settingsButton.hidden = !options.onSettings;
  const addSettings = (...nodes: Node[]) => {
    settings.append(...nodes);
    settingsButton.hidden = !settings.childNodes.length;
  };
  if (options.settings?.length) addSettings(...options.settings);
  navigation.append(play);
  if (resume) {
    const continueButton = button(resume.label, "", doc);
    continueButton.onclick = () => resume.run();
    navigation.append(continueButton);
  }
  navigation.append(how, about, settingsButton);
  /** A screen of the game's own on the front door, after Play: `label` is its button, `open` goes there. */
  const addEntry = (label: string, open: () => void) => {
    const entry = button(label, "", doc);
    entry.onclick = () => open();
    how.before(entry);
    return entry;
  };
  markPrimary();
  home.append(title, description);
  actions.append(navigation, choices, hosting, error);
  element.append(head.element, home, actions, dialog.dialog, parking);
  const { dispose, startBackground } = menuBackground(
    options,
    element,
    releaseEscape,
    releaseKeys,
  );
  return {
    element,
    help,
    settings,
    addSettings,
    addEntry,
    play,
    singlePlayer,
    hostRoom,
    joinRoom,
    showPlayMenu,
    dialog: dialog.dialog,
    dispose,
    startBackground,
  };
}
