import { type Frame } from "fuse-netcode";
import { button, el } from "fuse-ui";
import { DURATION, carried, type World } from "../engine/world.js";
import type { View } from "../online/game.js";
import { COLORS } from "../render/scene.js";
import { resultBar, resultReport, shiftResult } from "./result-report.js";
import type { Page } from "./page.js";
import type { RoomUI, RoomOptions } from "./room-ui.js";

export class RoomDisplay {
  private previous: World | undefined;
  /** Rebuild the report only when its contents change. */
  private shownResult = "";
  constructor(
    private readonly page: Page,
    private readonly opts: RoomOptions,
    private readonly ui: RoomUI,
    private readonly role: { host: boolean; shared: boolean },
  ) {}

  showRoomScreen(frame: Frame<View>, mine: View["seats"][number] | undefined) {
    const { party } = this.page;
    const { solo, display } = this.opts;
    const { role } = this;
    const { main, lobby, name, play, pad } = this.ui;
    main.dataset.phase = frame.stage;
    main.dataset.screen = frame.stage === "lobby" ? "lobby" : "play";
    main.dataset.tick = String(frame.tick);
    main.dataset.layout =
      role.shared && !display && !!mine ? "controller" : "arena";
    name.form.hidden = !!party || solo || display || !!mine;
    lobby.hidden = !!party || frame.stage !== "lobby";
    play.hidden = frame.stage === "lobby";
    pad.hidden = display || !mine || frame.stage !== "running";
  }

  showController(frame: Frame<View>, mine: View["seats"][number] | undefined) {
    const { solo, display } = this.opts;
    const { role } = this;
    const { playScreen } = this.ui.controls;
    const { personal, add, sharedTv, c } = this.ui;
    // Only the shift itself: the lobby and the results are tapped, and a shared screen's phone is its own pad.
    playScreen.update(
      !display && !(role.shared && mine) && frame.stage === "running",
    );
    c.hidden = role.shared && !display && !!mine;
    personal.hidden = display;
    add.hidden =
      !role.host || frame.seats.filter((s) => !s.watcher).length >= 5;
    sharedTv.update(
      role.shared,
      role.host && !display && !solo && frame.stage === "lobby",
    );
  }

  updateMenu(frame: Frame<View>, mine: View["seats"][number] | undefined) {
    const { party, liveRoom } = this.page;
    const { solo, display } = this.opts;
    const { role } = this;
    const { gameMenu, coarse, ready } = this.ui;
    gameMenu.update({
      canLeave: !party,
      canLobby:
        !party && role.host && !display && !solo && frame.stage !== "lobby",
      touch: coarse() || (role.shared && !!mine),
      spectator: display,
      display,
    });
    ready.hidden = display || !mine;
    ready.textContent = frame.ready[liveRoom.self]
      ? "WAITING FOR CREW…"
      : "READY";
  }

  showResults(frame: Frame<View>, mine: View["seats"][number] | undefined) {
    const { party, social, liveRoom } = this.page;
    const { solo, display } = this.opts;
    const { role } = this;
    const { results } = this.ui;
    // A newcomer without a seat still needs the name form, which the screen would cover.
    const result =
      party || (!mine && !display && !solo)
        ? undefined
        : shiftResult(frame, { self: liveRoom.self, host: role.host, solo });
    if (!result) {
      if (results.open) results.hide();
      this.shownResult = "";
    } else {
      // The bar's own fields do not rebuild the report; an account that turns up after the shift gets its button.
      const shown = JSON.stringify([
        { ...result, host: false, ready: false, waiting: "" },
        result.rows.map((row) => social.friends.publicIdOfMember(row.id)),
      ]);
      const first = !this.shownResult;
      if (shown !== this.shownResult) {
        this.shownResult = shown;
        results.show(
          resultReport(result, {
            color: (slot) => COLORS[slot] ?? "#eef0ff",
            friend: (id) => {
              const publicId = social.friends.publicIdOfMember(id);
              return publicId
                ? social.friends.friendButton(publicId)
                : undefined;
            },
          }),
        );
      }
      results.update(resultBar(result));
      if (first)
        results.actions
          .querySelector<HTMLButtonElement>("button.is-primary")
          ?.focus();
    }
  }

  showRoster(frame: Frame<View>) {
    const { liveRoom } = this.page;
    const { role } = this;
    const { roster } = this.ui;
    roster.update(
      frame.seats
        .filter((s) => !s.watcher)
        .map((s) => ({
          id: s.id,
          slot: s.slot,
          name: s.name,
          status: s.bot
            ? "BOT"
            : !s.connected
              ? "AWAY"
              : frame.ready[s.id]
                ? "READY"
                : "NOT READY",
          color: COLORS[s.slot]!,
          host: s.id === frame.managerId,
        })),
    );
    for (const [id, row] of roster.entries()) {
      const s = frame.seats.find((s) => s.id === id);
      let b = row.querySelector<HTMLButtonElement>(".remove");
      if (role.host && s?.bot && !b) {
        b = button("×", "remove");
        b.onclick = () =>
          liveRoom.runtime?.command({ type: "bot", action: "remove", id });
        row.append(b);
      }
    }
  }

  showScores(frame: Frame<View>, w: World) {
    const { timer, scores } = this.ui;
    const seconds = Math.ceil((DURATION - w.tick) / 20);
    timer.textContent = `${Math.floor(seconds / 60)
      .toString()
      .padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
    scores.replaceChildren(
      ...w.hunters.map((h) => {
        const card = el("div", "", "score");
        card.style.setProperty("--hunter", COLORS[h.slot]!);
        card.append(
          el("span", frame.seats.find((s) => s.id === h.id)?.name ?? "Hunter"),
          el("strong", String(h.score).padStart(3, "0")),
          el("small", `${h.tank.length}/5 · +${carried(w, h)} carried`),
        );
        return card;
      }),
    );
  }

  showHunter(w: World, mine: View["seats"][number] | undefined) {
    const { liveRoom } = this.page;
    const { pulse } = this.ui.controls;
    const { personal, hint } = this.ui;
    const me = w.hunters.find((h) => h.id === liveRoom.self);
    if (me) {
      personal.dataset.x = String(me.x);
      personal.dataset.y = String(me.y);
    }
    personal.textContent = me
      ? `${mine?.name ?? "Hunter"} · BANKED ${me.score} · TANK ${me.tank.length}/5 · CARRYING ${carried(w, me)}`
      : "Watching the night crew";
    pulse.textContent = me?.cooldown
      ? `PULSE ${(me.cooldown / 20).toFixed(1)}s`
      : "AIR PULSE";
    hint.textContent = me?.deposit
      ? "CONTAINING… Hold still."
      : me?.tank.length === 5
        ? "TANK FULL — reach either shrine and hold still."
        : "WASD / ARROWS move   ·   J / MOUSE vacuum   ·   SPACE pulse";
    return me;
  }

  playSounds(w: World, me: World["hunters"][number] | undefined) {
    const { audio, liveRoom } = this.page;
    if (this.previous && me) {
      const old = this.previous.hunters.find((h) => h.id === liveRoom.self);
      if (old) {
        if (me.score > old.score) audio.cue("deposit");
        else if (me.tank.length > old.tank.length) audio.cue("capture");
        if (me.pulse > old.pulse) audio.cue("pulse");
        if (me.stun > old.stun) audio.cue("hit");
      }
    }
    this.previous = w;
  }
}
