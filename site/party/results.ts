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

export function createPartyResults(
  root: HTMLElement,
  send: (command: PartyCommand) => void,
  clock: ChoiceClock = browserClock(root.ownerDocument.defaultView!),
) {
  const doc = root.ownerDocument,
    el = elementsFor(doc);
  let state: PartySnapshot;
  let selected = "";
  let choiceDeadline: number | undefined;
  let stopClock: (() => void) | undefined;
  let signature = "";
  const choices = el("div", "", "party-choices");
  const end = createDialog({ title: "End Cup?", document: doc });
  end.dialog.classList.add("fui-menu-dialog", "party-end-dialog");
  const confirm = button("End Cup", "fui-button-danger", doc);
  confirm.onclick = () => {
    end.dialog.close();
    if (host() && !online()) send({ type: "lobby", revision: state.revision });
  };
  end.body.append(
    el(
      "p",
      "This clears the scores and returns connected players to the room.",
    ),
  );
  end.actions.append(confirm);
  const screen = createResultsScreen({ document: doc, onAction });
  screen.element.classList.add("party-results");
  screen.element.setAttribute("aria-label", "Cup results");
  root.replaceChildren(screen.element, end.dialog);

  const host = () => !state.display && state.selfId === state.hostId;
  const player = (id: string) => state.players.find((p) => p.id === id)!;
  const color = (id: string) => partyColor(player(id).slot);
  const gameName = (id: string) => partyGame(id)!.name;
  const seconds = () =>
    choiceDeadline === undefined
      ? 0
      : Math.max(0, Math.ceil((choiceDeadline - clock.now()) / 1000));
  const picker = () =>
    state.chooserId && seconds() > 0 ? state.chooserId : state.hostId;
  const canAdvance = () =>
    !state.display && state.phase === "results" && picker() === state.selfId;
  const online = () =>
    state.players.every((p) => p.online) &&
    (!state.config.shared || state.tvOnline);

  function onAction(id: string) {
    if (id === "leave") send({ type: "leave" });
    if (id === "end" && host() && !online()) end.show({ title: "End Cup?" });
    if (id === "rematch" && host() && state.phase === "finished")
      send({ type: "lobby", revision: state.revision });
    // Recheck the deadline at the tap, not only on the last countdown tick.
    if (id === "next" && canAdvance() && online() && selected)
      send({ type: "next", gameId: selected, revision: state.revision });
  }

  function bar() {
    const actions: ResultsAction[] = [{ id: "leave", label: "Leave party" }];
    const finished = state.phase === "finished";
    const choosing = state.config.trailingPicks && state.remaining.length > 1;
    let status = "";
    if (finished || !online()) {
      if (host())
        actions.push({
          id: finished ? "rematch" : "end",
          label: finished ? "Rematch" : "End Cup",
          primary: true,
        });
      if (!finished) status = "Waiting for everyone to reconnect.";
      else if (!host()) status = "Waiting for the host.";
    } else {
      if (canAdvance())
        actions.push({
          id: "next",
          label: "Next game",
          primary: true,
          disabled: !selected,
        });
      if (!choosing) status = `Up next · ${gameName(selected)}`;
      else {
        status = canAdvance()
          ? "Choose your next game"
          : `${player(picker()).name} chooses next`;
        if (seconds()) status += ` · ${seconds()}s`;
      }
    }
    for (const item of choices.querySelectorAll<HTMLButtonElement>("button")) {
      item.disabled = !choosing || !canAdvance() || !online();
      item.setAttribute(
        "aria-pressed",
        String(
          item.dataset.partyChoice === selected && (!choosing || canAdvance()),
        ),
      );
    }
    screen.update({ actions, status });
    for (const action of ["next", "rematch"])
      screen.actions
        .querySelector(`[data-action="${action}"]`)
        ?.setAttribute(`data-party-${action}`, "");
    if (!seconds() && stopClock) {
      stopClock();
      stopClock = undefined;
    }
  }

  function lineup() {
    choices.replaceChildren();
    for (const pick of state.remaining) {
      const game = partyGame(pick.gameId)!;
      const item = button("", "", doc);
      item.dataset.partyChoice = pick.gameId;
      const owner = state.players.find((p) => p.home?.gameId === game.id);
      if (owner) item.style.setProperty("--party-owner", color(owner.id));
      item.append(
        el("strong", game.name),
        el("small", partyDuration(pick, game)),
      );
      if (owner) item.append(el("small", owner.name));
      item.onclick = () => {
        if (!canAdvance() || !online() || !state.config.trailingPicks) return;
        selected = game.id;
        bar();
      };
      choices.append(item);
    }
    return choices;
  }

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

  function report() {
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
      sections: finished
        ? []
        : [{ title: "Still to play", content: [lineup()] }],
      details: { title: "Game by game", content: state.results.map(breakdown) },
    });
  }
  return {
    update(next: PartySnapshot) {
      if (end.dialog.open) end.dialog.close();
      state = next;
      // Translate the server's remaining window onto this device's monotonic
      // clock, even when the report itself hasn't changed since the last poll.
      choiceDeadline = next.chooserUntil;
      if (choiceDeadline !== undefined && next.serverNow !== undefined)
        choiceDeadline = clock.now() + (choiceDeadline - next.serverNow);
      const key = JSON.stringify([next.phase, next.results, next.remaining]);
      if (signature !== key) {
        signature = key;
        selected = next.remaining[0]?.gameId ?? "";
        report();
      }
      bar();
      if (!stopClock && seconds() > 0) stopClock = clock.everySecond(bar);
    },
    destroy() {
      stopClock?.();
      if (end.dialog.open) end.dialog.close();
      end.dialog.remove();
      screen.hide();
      screen.element.remove();
    },
  };
}
