import type { Frame } from "fuse-netcode";
import { button, el } from "fuse-ui";
import type { Fact, WorldView } from "../engine/view.js";
import type { BirdsSettings, BirdsView } from "../online/game.js";
import type { RoomOptions, RoomElements } from "./room-layout.js";
import type { BattleControls, RoomState } from "./battle-controls.js";
import { COLORS, social } from "./site.js";
import { matchResult, resultBar, resultReport } from "./result-report.js";

type ActiveBird = WorldView["players"][number];
export class RoomDisplay {
  private readonly cards = new Map<string, HTMLElement>();
  private shotOutcome: "miss" | "hit" | undefined;
  constructor(
    private readonly state: RoomState,
    private readonly options: RoomOptions,
    private readonly elements: RoomElements,
    private readonly controls: BattleControls,
  ) {}
  clearFeedback() {
    this.elements.shotFeedback("");
    this.shotOutcome = undefined;
  }
  showShot(fact: Fact) {
    const { say, shotFeedback } = this.elements;
    if (fact.type === "rejected" && fact.actor === this.state.me)
      say(fact.reason ?? "That action was not accepted.");
    if (fact.type === "shot") {
      this.shotOutcome = "miss";
      shotFeedback("");
    }
    if (fact.type === "damage" || fact.type === "pickup")
      this.shotOutcome = "hit";
    if (fact.type === "turn") {
      if (this.shotOutcome === "miss") shotFeedback("Missed.");
      this.shotOutcome = undefined;
    }
    if (fact.type === "damage")
      shotFeedback(
        `${this.state.view?.players.find((p) => p.id === fact.actor)?.name ?? "Bird"} lost ${fact.amount} health.`,
      );
    if (fact.type === "pickup")
      shotFeedback(
        fact.amount
          ? "Supply collected: +1 Scatter Bomb."
          : "Supply collected. Scatter ammunition is already full.",
      );
  }
  showGameScreen(
    frame: Frame<BirdsView>,
    seat: { inLobby: boolean; seated: boolean },
  ) {
    const { gameMenu, coarse, lobby, board, playScreen, nameEntry, page } =
      this.elements;
    const { inLobby, seated } = seat;
    this.elements.setOwnSeat(
      frame.seats.find((s) => s.id === this.state.me && !s.watcher),
    );
    gameMenu.update({
      canLobby:
        this.state.host &&
        !this.options.display &&
        !this.options.practice &&
        !this.options.solo &&
        !inLobby,
      touch: coarse(),
      spectator: this.options.display,
      display: this.options.display,
    });
    lobby.hidden = !inLobby;
    board.hidden = inLobby;
    playScreen.update(
      !inLobby &&
        !this.options.display &&
        frame.stage !== "over" &&
        this.state.view?.phase !== "over",
    );
    nameEntry.form.hidden = this.options.display || seated || !inLobby;
    page.dataset.screen = inLobby ? "lobby" : "battle";
  }
  showRoster(frame: Frame<BirdsView>, inLobby: boolean) {
    const { roster } = this.elements;
    roster.update(
      frame.seats
        .filter((s) => !s.watcher)
        .map((s) => ({
          id: s.id,
          slot: s.slot,
          name:
            s.id === this.state.me && s.name.toLowerCase() !== "you"
              ? `${s.name} (you)`
              : s.name,
          status: s.bot ? "AI" : s.connected ? "READY" : "AWAY",
          color: COLORS[s.slot]!,
          host: s.id === frame.managerId,
        })),
    );
    if (this.options.solo && inLobby)
      for (const [id, row] of roster.entries()) {
        if (
          !frame.seats.some((s) => s.id === id && s.bot) ||
          row.querySelector(".birds-remove")
        )
          continue;
        const remove = button("×", "birds-remove");
        remove.setAttribute("aria-label", "Remove bot");
        remove.onclick = () =>
          this.state.runtime.command({ type: "bot", action: "remove", id });
        row.append(remove);
      }
  }
  showLobbyActions(
    frame: Frame<BirdsView>,
    settings: BirdsSettings,
    inLobby: boolean,
  ) {
    const { sharedTv, start, lobbyNote } = this.elements;
    sharedTv.update(
      settings.display,
      this.state.host &&
        !this.options.display &&
        !this.options.practice &&
        inLobby,
    );
    const present = frame.seats.filter((s) => !s.watcher && s.connected).length;
    start.hidden = !this.state.host;
    start.disabled = present < 2;
    lobbyNote.textContent = this.state.host
      ? `${present}/5 birds ready. ${present < 2 ? (this.options.solo ? "Add an AI bird to start." : "Invite a friend to start.") : "Start when your flock is ready."}`
      : "Waiting for the host to start.";
  }
  showMatchResults(frame: Frame<BirdsView>) {
    const { liveResults } = this.elements;
    const result = this.state.view
      ? matchResult(this.state.view, {
          me: this.state.me,
          host: this.state.host,
          bots: new Set(frame.seats.filter((s) => s.bot).map((s) => s.id)),
        })
      : null;
    liveResults.render(result, {
      friends: social.friends,
      report: (result, friend) =>
        resultReport(result, {
          color: (slot) => COLORS[slot] ?? "#ffffff",
          friend,
        }),
      bar: resultBar,
    });
  }
  showScorebar(view: WorldView, player: ActiveBird) {
    const { scorebar } = this.elements;
    scorebar.replaceChildren(
      ...view.players.map((p) => {
        let card = this.cards.get(p.id);
        if (!card) {
          card = el("article", "", "birds-player");
          this.cards.set(p.id, card);
        }
        card.style.setProperty("--bird", COLORS[p.slot]!);
        card.dataset.playerId = p.id;
        card.dataset.appliedOrdinal = String(p.ordinal);
        card.dataset.ammo = String(p.ammo);
        card.classList.toggle("current", p.id === player.id);
        card.classList.toggle("eliminated", p.hp === 0);
        card.replaceChildren(
          el(
            "span",
            `${p.name}${p.id === this.state.me && !this.options.practice && p.name.toLowerCase() !== "you" ? " · YOU" : ""}`,
          ),
          el("b", p.hp > 0 ? String(p.hp) : "OUT"),
        );
        return card;
      }),
    );
  }
  showTurnActions(view: WorldView, player: ActiveBird) {
    const {
      turn,
      pebbleCount,
      scatterCount,
      pebble,
      scatter,
      pass,
      turnActions,
      cameraBar,
    } = this.elements;
    turn.textContent = this.options.practice
      ? `SOLO PRACTICE · WIND ${view.wind}`
      : `${player.id === this.state.me ? "YOUR TURN" : `${player.name}'S TURN`}  ·  ${view.phase === "aiming" ? `${Math.ceil(view.timeLeft)}s` : view.phase.toUpperCase()}  ·  WIND ${view.wind < 0 ? "←" : view.wind > 0 ? "→" : "—"} ${Math.abs(view.wind)}`;
    pebbleCount.textContent = "∞";
    scatterCount.textContent = `×${player.ammo}`;
    pebble.setAttribute("aria-label", "Pebble, unlimited ammunition");
    scatter.setAttribute(
      "aria-label",
      `Scatter Bomb, ${player.ammo} shots remaining`,
    );
    pebble.disabled = !this.controls.canPlay();
    scatter.disabled = !this.controls.canPlay() || player.ammo === 0;
    pass.disabled = !this.controls.canPlay();
    turnActions.hidden = this.options.display;
    cameraBar.hidden = this.options.display;
  }
  showTurnHint(view: WorldView, player: ActiveBird) {
    const { hint } = this.elements;
    hint.textContent = this.options.display
      ? "Scan the room QR on your phone to play."
      : !this.state.battlefieldReady
        ? "Preparing the battlefield…"
        : view.phase === "aiming" &&
            view.players[view.active]?.id === this.state.me &&
            !this.state.runtime.admitted
          ? "Waiting for your seat to reconnect…"
          : this.controls.canPlay()
            ? "Pull your bird backwards to aim. Release to fire. Drag elsewhere to pan."
            : `Watch ${player.name}. You can still explore the map.`;
  }
  showMapOverlay(view: WorldView) {
    const { overlay, overlayTitle, overlayText, rematch, toLobby } =
      this.elements;
    // The battle's result is the results screen's; this card is for a map being made and a round that broke.
    overlay.hidden = !["preparing", "fault"].includes(view.phase);
    overlayTitle.textContent =
      view.phase === "preparing" ? "SHAPING THE ISLANDS" : "ROUND INTERRUPTED";
    overlayText.textContent =
      view.phase === "preparing"
        ? this.options.practice
          ? "Preparing your practice map…"
          : "Checking that every bird has an opening shot…"
        : (view.fault ?? "");
    rematch.hidden = toLobby.hidden =
      !this.state.host || view.phase === "preparing";
  }
}
