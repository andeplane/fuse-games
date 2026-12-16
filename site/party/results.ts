import {
  partyGame,
  partyStandings,
  type PartyCommand,
  type PartyResult,
  type PartySnapshot,
} from "fuse-network-protocol";
import {
  button,
  createDialog,
  createResultsScreen,
  elementsFor,
  type ResultsAction,
  type ResultsHighlight,
} from "fuse-ui";
import { partyColor, partyDuration } from "./lobby.js";

interface ChoiceClock {
  now(): number;
  everySecond(tick: () => void): () => void;
}

function browserClock(view: Window): ChoiceClock {
  return {
    now: () => view.performance.timeOrigin + view.performance.now(),
    everySecond(tick) {
      const handle = view.setInterval(tick, 1_000);
      return () => view.clearInterval(handle);
    },
  };
}

const gameName = (id: string) => partyGame(id)!.name;
function awardDetails(
  state: PartySnapshot,
  el: ReturnType<typeof elementsFor>,
) {
  const player = (id: string) => state.players.find((p) => p.id === id)!;
  const color = (id: string) => partyColor(player(id).slot);
  function breakdown(result: PartyResult) {
    const panel = el("section", "", "party-game-report");
    const game = partyGame(result.gameId)!;
    const played = partyDuration({ rounds: result.rounds, minutes: 0 }, game);
    panel.append(el("h4", game.name + " · " + played));
    const awards = partyStandings(state.players, [], result.standings);
    for (const { id, points, place } of result.standings) {
      const gain = awards.find((a) => a.id === id)!.points;
      const line = el("div");
      line.style.setProperty("--party-player", color(id));
      line.append(
        el("strong", `${place}. ${player(id).name}`),
        el("span", `${points} pts`),
        el("span", `+${gain} Cup`),
      );
      panel.append(line);
    }
    return panel;
  }

  function badges() {
    const cards: ResultsHighlight[] = [];
    for (const result of state.results) {
      const owner = state.players.find((p) => p.home?.gameId === result.gameId);
      if (!owner) continue;
      const winners = result.standings.filter((s) => s.place === 1);
      if (winners.length !== 1) continue;
      const id = winners[0]!.id;
      cards.push({
        title: gameName(result.gameId),
        icon: "★",
        winners: [{ name: player(id).name, color: color(id) }],
        detail:
          id === owner.id
            ? "Defended their home game"
            : `Took ${owner.name}’s badge`,
      });
    }
    return cards;
  }

  return { player, color, breakdown, badges };
}

function showReport(
  state: PartySnapshot,
  screen: ReturnType<typeof createResultsScreen>,
  el: ReturnType<typeof elementsFor>,
  lineup: () => HTMLElement,
) {
  const { player, color, breakdown, badges } = awardDetails(state, el);
  const finished = state.phase === "finished";
  const last = state.results.at(-1)!;
  const game = gameName(last.gameId);
  const winners = (finished ? state.scores : last.standings).filter(
    (p) => p.place === 1,
  );
  const winner = winners.length === 1 ? winners[0] : undefined;
  const names = winners.map((p) => player(p.id).name).join(" + ");
  const awards = partyStandings(state.players, [], last.standings);
  const cards = badges();
  const title = finished ? "the Cup" : game;
  screen.show({
    game: "Fuse Party",
    kicker: finished
      ? "Cup complete"
      : `Game ${state.results.length} of ${state.config.picks.length}`,
    context: `${game} · ${state.players.length} players`,
    headline: winner
      ? `${names} wins ${title}`
      : finished
        ? "Shared Cup"
        : "Shared win",
    ...(!winner ? { summary: names } : { accent: color(winner.id) }),
    standings: {
      title: finished ? "Final Cup standings" : "Cup standings",
      columns: ["Last", "+Cup", "Total"],
      rows: state.scores.map(({ id, place, points }) => ({
        id,
        name: player(id).name,
        color: color(id),
        placement: place,
        you: !state.display && state.selfId === id,
        values: [
          String(last.standings.find((s) => s.id === id)!.points),
          `+${awards.find((s) => s.id === id)!.points}`,
          String(points),
        ],
      })),
      note: `Last shows ${game} points. Earn 2 Cup points per rival beaten and 1 per tie.`,
    },
    ...(cards.length ? { highlights: { title: "Home badges", cards } } : {}),
    sections: finished ? [] : [{ title: "Still to play", content: [lineup()] }],
    details: { title: "Game by game", content: state.results.map(breakdown) },
  });
}

export function createPartyResults(
  root: HTMLElement,
  send: (command: PartyCommand) => void,
  clock: ChoiceClock = browserClock(root.ownerDocument.defaultView!),
) {
  const { update, destroy } = new ResultsController(root, send, clock);
  return { update, destroy };
}

class ResultsController {
  private state!: PartySnapshot;
  private selected = "";
  private choiceDeadline?: number;
  private stopClock?: () => void;
  private signature = "";
  private readonly doc: Document;
  private readonly el: ReturnType<typeof elementsFor>;
  private readonly choices: HTMLElement;
  private readonly end: ReturnType<typeof createDialog>;
  private readonly screen: ReturnType<typeof createResultsScreen>;
  constructor(
    root: HTMLElement,
    private readonly send: (command: PartyCommand) => void,
    private readonly clock: ChoiceClock,
  ) {
    const doc = (this.doc = root.ownerDocument);
    const el = (this.el = elementsFor(doc));
    this.choices = el("div", "", "party-choices");
    const end = (this.end = createDialog({ title: "End Cup?", document: doc }));
    end.dialog.classList.add("fui-menu-dialog", "party-end-dialog");
    const confirm = button("End Cup", "fui-button-danger", doc);
    confirm.onclick = () => {
      end.dialog.close();
      if (this.host() && !this.online())
        send({ type: "lobby", revision: this.state.revision });
    };
    end.body.append(
      el(
        "p",
        "This clears the scores and returns connected players to the room.",
      ),
    );
    end.actions.append(confirm);
    const screen = (this.screen = createResultsScreen({
      document: doc,
      onAction: this.onAction,
    }));
    screen.element.classList.add("party-results");
    screen.element.setAttribute("aria-label", "Cup results");
    root.replaceChildren(screen.element, end.dialog);
  }

  private readonly host = () =>
    !this.state.display && this.state.selfId === this.state.hostId;
  private readonly player = (id: string) =>
    this.state.players.find((p) => p.id === id)!;
  private readonly color = (id: string) => partyColor(this.player(id).slot);
  private readonly seconds = () =>
    this.choiceDeadline === undefined
      ? 0
      : Math.max(0, Math.ceil((this.choiceDeadline - this.clock.now()) / 1000));
  private readonly picker = () =>
    this.state.chooserId && this.seconds() > 0
      ? this.state.chooserId
      : this.state.hostId;
  private readonly canAdvance = () =>
    !this.state.display &&
    this.state.phase === "results" &&
    this.picker() === this.state.selfId;
  private readonly online = () =>
    this.state.players.every((p) => p.online) &&
    (!this.state.config.shared || this.state.tvOnline);

  private readonly onAction = (id: string) => {
    if (id === "leave") this.send({ type: "leave" });
    if (id === "end" && this.host() && !this.online())
      this.end.show({ title: "End Cup?" });
    if (id === "rematch" && this.host() && this.state.phase === "finished")
      this.send({ type: "lobby", revision: this.state.revision });
    // Recheck the deadline at the tap, not only on the last countdown tick.
    if (id === "next" && this.canAdvance() && this.online() && this.selected)
      this.send({
        type: "next",
        gameId: this.selected,
        revision: this.state.revision,
      });
  };

  private nextGameStatus(choosing: boolean) {
    if (!choosing) return `Up next · ${gameName(this.selected)}`;
    let status = this.canAdvance()
      ? "Choose your next game"
      : `${this.player(this.picker()).name} chooses next`;
    if (this.seconds()) status += ` · ${this.seconds()}s`;
    return status;
  }
  private updateChoices(choosing: boolean) {
    for (const item of this.choices.querySelectorAll<HTMLButtonElement>(
      "button",
    )) {
      item.disabled = !choosing || !this.canAdvance() || !this.online();
      item.setAttribute(
        "aria-pressed",
        String(
          item.dataset.partyChoice === this.selected &&
            (!choosing || this.canAdvance()),
        ),
      );
    }
  }

  private actionStatus(
    actions: ResultsAction[],
    { choosing, finished }: { choosing: boolean; finished: boolean },
  ) {
    if (finished || !this.online()) {
      if (this.host())
        actions.push({
          id: finished ? "rematch" : "end",
          label: finished ? "Rematch" : "End Cup",
          primary: true,
        });
      if (!finished) return "Waiting for everyone to reconnect.";
      return this.host() ? "" : "Waiting for the host.";
    }
    if (this.canAdvance())
      actions.push({
        id: "next",
        label: "Next game",
        primary: true,
        disabled: !this.selected,
      });
    return this.nextGameStatus(choosing);
  }

  private readonly bar = () => {
    const actions: ResultsAction[] = [{ id: "leave", label: "Leave party" }];
    const finished = this.state.phase === "finished";
    const choosing =
      this.state.config.trailingPicks && this.state.remaining.length > 1;
    const status = this.actionStatus(actions, { choosing, finished });
    this.updateChoices(choosing);
    this.screen.update({ actions, status });
    for (const action of ["next", "rematch"])
      this.screen.actions
        .querySelector(`[data-action="${action}"]`)
        ?.setAttribute(`data-party-${action}`, "");
    if (!this.seconds() && this.stopClock) {
      this.stopClock();
      this.stopClock = undefined;
    }
  };

  private readonly lineup = () => {
    this.choices.replaceChildren();
    for (const pick of this.state.remaining) {
      const game = partyGame(pick.gameId)!;
      const item = button("", "", this.doc);
      item.dataset.partyChoice = pick.gameId;
      const owner = this.state.players.find((p) => p.home?.gameId === game.id);
      if (owner) item.style.setProperty("--party-owner", this.color(owner.id));
      item.append(
        this.el("strong", game.name),
        this.el("small", partyDuration(pick, game)),
      );
      if (owner) item.append(this.el("small", owner.name));
      item.onclick = () => {
        if (
          !this.canAdvance() ||
          !this.online() ||
          !this.state.config.trailingPicks
        )
          return;
        this.selected = game.id;
        this.bar();
      };
      this.choices.append(item);
    }
    return this.choices;
  };

  readonly update = (next: PartySnapshot) => {
    if (this.end.dialog.open) this.end.dialog.close();
    this.state = next;
    // Translate the server's remaining window onto this device's monotonic
    // clock, even when the report itself hasn't changed since the last poll.
    this.choiceDeadline = next.chooserUntil;
    if (this.choiceDeadline !== undefined && next.serverNow !== undefined)
      this.choiceDeadline =
        this.clock.now() + (this.choiceDeadline - next.serverNow);
    const key = JSON.stringify([next.phase, next.results, next.remaining]);
    if (this.signature !== key) {
      this.signature = key;
      this.selected = next.remaining[0]?.gameId ?? "";
      showReport(this.state, this.screen, this.el, this.lineup);
    }
    this.bar();
    if (!this.stopClock && this.seconds() > 0)
      this.stopClock = this.clock.everySecond(this.bar);
  };
  readonly destroy = () => {
    this.stopClock?.();
    if (this.end.dialog.open) this.end.dialog.close();
    this.end.dialog.remove();
    this.screen.hide();
    this.screen.element.remove();
  };
}
