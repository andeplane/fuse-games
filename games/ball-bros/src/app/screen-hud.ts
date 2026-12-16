import { elementsFor } from "fuse-ui";
import type { RoomView } from "../online/game.js";
import type { BallView } from "../engine/view.js";
import { present, type Model } from "./presenter.js";
import type { ScreenOptions, ScreenState } from "./screen-options.js";
import type { Screen } from "./screen-elements.js";
import type { bindControls } from "./screen-controls.js";
import { createRoomHud } from "./room-hud.js";

type ControlsBinding = ReturnType<typeof bindControls>;
function liveRound(
  v: BallView | RoomView,
  options: ScreenOptions,
  state: ScreenState,
) {
  // Live: a round under way on this device's own arena (not a shared screen's TV or its phone controllers).
  const phase = v.arena?.phase,
    live =
      !options.online?.display &&
      !(options.online && state.shared) &&
      (!("stage" in v) || v.stage === "running") &&
      (phase === "countdown" || phase === "playing");
  return live;
}
function showScores(screen: Screen, model: Model) {
  const { cards, clock, mapName, powers, toast } = screen;
  const el = elementsFor(clock.ownerDocument);
  cards.forEach((c) => (c.hidden = true));
  for (const player of model.cards) {
    const card = cards[player.slot]!;
    card.hidden = false;
    card.replaceChildren(
      el("span", player.name, "player-name"),
      el("strong", player.armor),
      el("span", player.label, "card-label"),
    );
    card.classList.toggle("eliminated", !player.alive);
  }
  clock.textContent = model.time;
  mapName.textContent = model.map;
  powers.textContent = model.effects;
  powers.hidden = !model.effects;
  toast.textContent = model.toast;
}
function showModel(
  v: BallView,
  options: ScreenOptions,
  state: ScreenState,
  touch: () => boolean,
) {
  return present(
    v,
    options.online ? (state.runtime?.self ?? "") : undefined,
    !!state.runtime?.canManage && !options.online?.display,
    touch(),
  );
}
export function createHud(
  root: HTMLElement,
  options: ScreenOptions,
  state: ScreenState,
  { screen, input }: { screen: Screen; input: ControlsBinding },
) {
  const { touch, controlsRow, showResult, say } = screen;
  const room = createRoomHud({ root, options, state, screen, input });
  const { cancel, playScreen } = input;
  let previousHud = "";
  function score(v: BallView) {
    const model = showModel(v, options, state, touch);
    if (!options.party) showResult(model?.result);
    if (!model) return;
    const key = JSON.stringify(model);
    if (key === previousHud) return;
    previousHud = key;
    showScores(screen, model);
    if (model.result) {
      state.playing = false;
      cancel();
      say("Round complete");
    }
  }
  function update(v: BallView | RoomView): void {
    state.latest = v;
    root.dataset.phase = "stage" in v ? v.stage : (v.arena?.phase ?? "loading");
    const live = liveRound(v, options, state);
    playScreen.update(live);
    // Alone, the pads show only while the round runs; a room's follow its seat.
    if (!options.online) controlsRow.hidden = !live;
    if ("stage" in v && options.online && !room(v, options.online)) {
      previousHud = "";
      return;
    }
    score(v);
  }
  return {
    update,
    reset() {
      previousHud = "";
    },
  };
}
