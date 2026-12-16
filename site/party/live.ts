import {
  partyGame,
  type PartyAssignment,
  type PartySnapshot,
  type PartyCommand,
  type PartyReceipt,
} from "fuse-network-protocol";
import { button, el, PORTAL_GAMES } from "fuse-ui";
import { gamePagePath } from "fuse-ui/game-path";
import type { PartyGameMessage } from "fuse-ui/party-game";
import { partyColor } from "./lobby.js";

type PartyWindow = Window & { __fusePartyAssignment?: PartyAssignment };

function validReceipt(r: PartyReceipt, a: PartyAssignment) {
  return (
    r?.attempt === a.attempt &&
    Number.isSafeInteger(r.elapsedMs) &&
    r.elapsedMs > 0 &&
    r.elapsedMs <= 3600000 &&
    Array.isArray(r.places) &&
    r.places.length === a.seats.length &&
    a.seats.every(({ id }) =>
      r.places.some(
        (p) =>
          p?.id === id &&
          Number.isInteger(p.place) &&
          p.place >= 1 &&
          p.place <= a.seats.length,
      ),
    )
  );
}

function matchCard(state: PartySnapshot, base: string) {
  const a = state.assignment!;
  const game = partyGame(a.pick.gameId)!;
  const cover = el("section", "", "party-handoff");
  const card = el("article", "", "party-match");
  const art = PORTAL_GAMES.find((g) => g.id === game.id);
  if (art?.screenshot) {
    const image = el("img");
    image.src = base + art.screenshot;
    image.alt = "";
    card.append(image);
  }
  if (art) card.style.setProperty("--accent", art.accent);
  const info = el("div", "", "party-match-info");
  const count = state.results.length + 1;
  const clock = a.pick.minutes
    ? Math.max(
        1,
        Math.ceil((a.pick.minutes * 60000 - state.elapsedMs) / 60000),
      ) + " min left"
    : "of " + a.pick.rounds;
  const label = el(
    "p",
    "Game " +
      count +
      " / " +
      state.config.picks.length +
      "   ·   " +
      game.unit +
      " " +
      a.round +
      " " +
      clock,
    "party-kicker",
  );
  const title = el("h1", game.name);
  const home = state.players.find((p) => p.home?.gameId === game.id);
  const preset = game.presets.find((p) => p.id === a.pick.preset)?.label;
  const rules = el(
    "p",
    [home ? home.name + "’s pick" : "", preset].filter(Boolean).join("   ·   "),
    "party-match-preset",
  );
  const controls = el("div", "", "party-controls");
  controls.append(
    el("p", game.goal),
    el("p", game.keys, "party-keyboard"),
    el("p", game.touch, "party-touch"),
  );
  const roster = el("div", "", "party-match-roster");
  const status = el("p", "", "party-match-status");
  status.setAttribute("role", "status");
  const actions = el("div", "", "party-match-actions");

  return {
    cover,
    card,
    info,
    label,
    title,
    rules,
    controls,
    roster,
    status,
    actions,
    game,
  };
}

function updateRoster(
  roster: HTMLElement,
  a: PartyAssignment,
  state: PartySnapshot,
) {
  const scores = a.round > 1 ? state.roundScores : state.scores;
  roster.replaceChildren(el("span", a.round > 1 ? "This game" : "Cup"));
  for (const row of scores) {
    const player = state.players.find((p) => p.id === row.id)!;
    const name = el(
      "strong",
      player.name + "  " + row.points + (player.online ? "" : " · offline"),
    );
    name.style.color = partyColor(player.slot);
    roster.append(name);
  }
}

function statusText(
  state: PartySnapshot,
  progress: {
    failure: string;
    reported: boolean;
    started: boolean;
    slow: boolean;
  },
) {
  const { failure, reported, started, slow } = progress;
  if (state.disputed) return "Scores disagree. The host can replay this round.";
  if (failure) return failure;
  if (reported)
    return (
      "Confirming scores · " +
      state.pendingReports +
      " / " +
      state.players.length
    );
  if (started) return "Game in progress";
  return slow
    ? "Still connecting. Check that everyone has the party open."
    : "Connecting players…";
}

function roundNotice(message: PartyGameMessage, a: PartyAssignment) {
  if (message.type === "fuse-party-result") {
    if (!a.display && validReceipt(message.receipt, a)) return message;
  } else if (
    message.type === "fuse-party-running" &&
    message.attempt === a.attempt
  ) {
    return message;
  } else if (
    message.type === "fuse-party-error" &&
    message.attempt === a.attempt &&
    typeof message.message === "string"
  ) {
    return message;
  }
  return undefined;
}

function prepareFrame(
  frame: HTMLIFrameElement,
  game: NonNullable<ReturnType<typeof partyGame>>,
  {
    base,
    muted,
    assignment: a,
  }: { base: string; muted: boolean; assignment: PartyAssignment },
) {
  frame.title = game.name;
  frame.dataset.partyGame = game.id;
  frame.allow = "autoplay; fullscreen; gamepad";
  const url = new URL(gamePagePath(game.id), base);
  url.searchParams.set("party", "1");
  url.searchParams.set("room", a.code);
  if (a.display) url.searchParams.set("display", "1");
  if (muted) url.searchParams.set("mute", "");
  return url;
}

/** Keep the native game alive across polls and score acknowledgements for the same attempt. */
export function createPartyRound(
  root: HTMLElement,
  initial: PartySnapshot,
  send: (command: PartyCommand) => void,
  base: string,
  muted: boolean,
) {
  const a = initial.assignment!;
  const view: PartyWindow = window;
  let state = initial;
  let started = false,
    reported = false,
    slow = false,
    failure = "",
    expanded = false;
  const {
    cover,
    card,
    info,
    label,
    title,
    rules,
    controls,
    roster,
    status,
    actions,
    game,
  } = matchCard(state, base);
  const reconnect = button("Reconnect");
  reconnect.onclick = () => {
    if (reported) return;
    const replacement = frame.cloneNode(false) as HTMLIFrameElement;
    replacement.src = url.href;
    frame.replaceWith(replacement);
    frame = replacement;
    started = slow = expanded = false;
    failure = "";
    view.clearTimeout(patience);
    patience = waitForGame();
    render();
  };
  const retry = button("Replay round");
  retry.onclick = () => send({ type: "retry", attempt: a.attempt });
  const leave = button("Leave");
  leave.onclick = () => send({ type: "leave" });
  const reset = button("End Cup");
  reset.onclick = () => {
    if (view.confirm("End the Cup and take everyone back to the lobby?"))
      send({ type: "lobby", revision: state.revision });
  };
  const resume = button("Resume", "fui-button-primary");
  resume.onclick = () => {
    expanded = false;
    render();
    frame.focus();
  };
  actions.append(resume, reconnect, retry, reset, leave);
  info.append(label, title, rules, controls, roster, status, actions);
  card.append(info);
  cover.append(card);
  const toggle = button("Cup", "party-tab");
  toggle.setAttribute("aria-label", "Open Cup standings and controls");
  toggle.onclick = () => {
    expanded = true;
    render();
    resume.focus();
  };
  let frame = el("iframe", "", "party-frame");
  const url = prepareFrame(frame, game, { base, muted, assignment: a });
  const keyboard = (event: KeyboardEvent) => {
    if (event.key === "Escape" && expanded) resume.click();
  };
  function render() {
    const host = state.selfId === state.hostId;
    const issues = slow || !!failure || state.disputed;
    const running = started && !reported && !failure && !state.disputed;
    document.body.dataset.playing = String(running);
    cover.hidden = running && !expanded;
    frame.inert = !cover.hidden;
    toggle.hidden = !cover.hidden || a.display;
    resume.hidden = !running;
    reconnect.hidden = reported;
    actions.hidden = !expanded && !issues;
    retry.hidden = reset.hidden = !host;
    retry.disabled =
      state.players.some((p) => !p.online) || (a.shared && !state.tvOnline);
    status.textContent = statusText(state, {
      failure,
      reported,
      started,
      slow,
    });
    updateRoster(roster, a, state);
  }
  function receive(event: MessageEvent<PartyGameMessage>) {
    if (
      event.source !== frame.contentWindow ||
      event.origin !== view.location.origin ||
      !event.data ||
      reported
    )
      return;
    const message = roundNotice(event.data, a);
    if (!message) return;
    if (message.type === "fuse-party-result") {
      reported = true;
      failure = "";
      render();
      send({ type: "report", receipt: message.receipt });
    } else if (message.type === "fuse-party-running") {
      started = true;
      failure = "";
      render();
      frame.focus();
    } else {
      failure = message.message.slice(0, 180);
      render();
    }
  }
  view.addEventListener("message", receive);
  view.addEventListener("keydown", keyboard);
  root.replaceChildren(frame, cover, toggle);
  render();
  const seat = a.seats.findIndex((p) => p.id === state.selfId);
  // Keep simultaneous WebSocket upgrades within the shared-address budget.
  const mount = view.setTimeout(
    () => {
      view.__fusePartyAssignment = a;
      frame.src = url.href;
    },
    (seat < 0 ? a.seats.length : seat) * 300,
  );
  const waitForGame = () =>
    view.setTimeout(() => {
      slow = true;
      render();
    }, 15000);
  let patience = waitForGame();
  return {
    update(next: PartySnapshot) {
      state = next;
      render();
    },
    destroy() {
      view.removeEventListener("message", receive);
      view.removeEventListener("keydown", keyboard);
      view.clearTimeout(mount);
      view.clearTimeout(patience);
      delete view.__fusePartyAssignment;
      delete document.body.dataset.playing;
      root.replaceChildren();
    },
  };
}
