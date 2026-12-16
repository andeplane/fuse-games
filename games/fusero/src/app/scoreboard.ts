import { el } from "fuse-ui";
import type { View } from "../online/game.js";
import { CLASSIC_WEAPONS } from "../engine/classic/catalog.js";
import { score as classicScore } from "../engine/classic/match.js";
import type { RoomContext } from "./room-context.js";
import type { RoomUi } from "./room-ui.js";
import { COLORS } from "./arena.js";
type World = NonNullable<View["world"]>;
type Worm = World["worms"][number];

function showHud(ui: RoomUi, frame: View, world: World, me: string) {
  const { play, round, weapon, clock } = ui;
  play.style.setProperty(
    "--world-aspect",
    String(world.terrain.width / world.terrain.height),
  );
  round.textContent =
    frame.play.killLimit > 0
      ? `DEATHMATCH · ${frame.play.killLimit} KILLS`
      : "DEATHMATCH";
  const worm = world.worms.find((worm) => worm.id === me);
  const selectedWeapon = worm?.slots[worm.weapon];
  weapon.textContent = worm
    ? `${selectedWeapon ? CLASSIC_WEAPONS[selectedWeapon.weaponId]!.name.toUpperCase() : "WEAPON"} · ${worm.alive ? `${Math.max(0, Math.round(worm.health))}% HEALTH` : "KILLED"}${selectedWeapon?.reloading ? " · RELOADING" : selectedWeapon ? ` · ${Math.round(Math.max(0, selectedWeapon.charge) * 100)}% CHARGE` : ""}`
    : "SPECTATING";
  clock.textContent =
    frame.play.timeLimitMs > 0
      ? `${Math.max(0, Math.ceil((frame.play.timeLimitMs - world.elapsedMs) / 1000))}s`
      : "NO TIME LIMIT";

  return worm;
}

function showScores(ui: RoomUi, frame: View, world: World) {
  const { score } = ui;
  const scoreModel = world.worms.map((worm) => ({
    id: worm.id,
    slot: worm.slot,
    name: frame.seats.find((seat) => seat.id === worm.id)?.name ?? "Worm",
    score: classicScore(worm, frame.play),
    lives: worm.lives,
  }));
  const key = JSON.stringify(scoreModel);
  if (key !== ui.scoreKey) {
    ui.scoreKey = key;
    score.replaceChildren(
      ...scoreModel.map((worm) => {
        const chip = el(
          "span",
          `${worm.name}  ${worm.score}${frame.play.killLimit > 0 ? ` / ${frame.play.killLimit}` : ""}${worm.lives >= 0 ? ` · ${worm.lives} lives` : worm.lives === -1 ? " · OUT" : ""}`,
        );
        chip.style.setProperty(
          "--worm-color",
          COLORS[worm.slot % COLORS.length]!,
        );
        return chip;
      }),
    );
  }
}

interface OverlayFrame {
  ui: RoomUi;
  ctx: RoomContext;
  frame: View;
  world: World;
  worm: Worm | undefined;
  selecting: boolean;
  own: boolean;
}
function showLoadoutBar({
  ui,
  ctx,
  frame,
  worm,
  selecting,
  own,
}: OverlayFrame) {
  const { pad, weaponBar, weaponButtons, hints } = ui;
  const { display } = ctx;
  pad.hidden = display || !own || frame.stage !== "running" || selecting;
  weaponBar.hidden = display || !worm || frame.stage !== "running" || selecting;
  weaponButtons.forEach(({ key, name, charge }, index) => {
    const slot = worm?.slots[index],
      definition = slot ? CLASSIC_WEAPONS[slot.weaponId] : undefined;
    name.textContent = definition?.name ?? "";
    charge.value = slot ? Math.max(0, Math.min(1, slot.charge)) : 0;
    key.classList.toggle("selected", worm?.weapon === index);
    key.classList.toggle("reloading", slot?.reloading === true);
    key.setAttribute("aria-pressed", String(worm?.weapon === index));
    key.title = definition
      ? `${index + 1}: ${definition.name}${slot?.reloading ? " — reloading" : ""}`
      : `Slot ${index + 1}`;
  });
  hints.hidden = display;
}
function overlayLabels(
  { ui, ctx, frame, world, worm, selecting }: OverlayFrame,
  winner: string,
  dead: Worm | undefined,
) {
  const { host } = ctx;
  const { banner, message } = ui;
  const respawnIn =
    worm?.respawnAtMs === null
      ? 0
      : Math.max(
          0,
          Math.ceil(((worm?.respawnAtMs ?? 0) - world.elapsedMs) / 1000),
        );
  if (selecting) {
    banner.textContent = "CHOOSE YOUR WEAPONS";
    message.textContent =
      "The cave keeps running. Confirm your five weapons to resume.";
    return;
  }
  if (!dead) {
    banner.textContent = `${winner.toUpperCase()} WINS`;
    message.textContent = host
      ? "Play again, or return to the lobby."
      : "Waiting for the host. You can leave from the menu.";
    return;
  }
  if (dead.lives === -1) {
    banner.textContent = "OUT OF LIVES";
    message.textContent = "Watch the remaining worms fight it out.";
    return;
  }
  banner.textContent =
    respawnIn > 0 ? `RESPAWN IN ${respawnIn}` : "READY TO RESPAWN";
  message.textContent =
    frame.play.maxRespawnTimeMs === 0
      ? "You return automatically after the respawn delay."
      : "Press JUMP to return to the cave.";
}
function showOverlay(current: OverlayFrame) {
  const { ui, frame, world, worm, selecting } = current;
  const { overlay, chooseAgain, actions } = ui;
  const ended = frame.stage === "over",
    dead = !!worm && !worm.alive && !ended;
  overlay.hidden = ended || (!dead && !selecting);
  const winner =
    frame.seats.find((seat) => seat.id === (frame.winner || world.winner))
      ?.name ?? "Nobody";
  overlayLabels(current, winner, dead ? worm : undefined);
  chooseAgain.hidden = !selecting;
  actions.hidden = !selecting;

  return { winner, ended };
}
function showStandings(
  { ui, ctx, frame, world }: OverlayFrame,
  winner: string,
) {
  const { results } = ui;
  const { host, display, me } = ctx;
  const firstResults = !results.open;
  const completed = JSON.stringify([
    frame.matchId,
    world.winner,
    world.worms.map((item) => [
      item.id,
      item.kills,
      item.deaths,
      classicScore(item, frame.play),
    ]),
  ]);
  if (completed !== ui.resultKey) {
    ui.resultKey = completed;
    const standings = [...world.worms].sort((a, b) =>
      a.id === world.winner
        ? -1
        : b.id === world.winner
          ? 1
          : classicScore(b, frame.play) - classicScore(a, frame.play) ||
            a.slot - b.slot,
    );
    const winningWorm = world.worms.find((item) => item.id === world.winner);
    results.show({
      game: "FUSERO",
      context: `1 deathmatch / ${world.worms.length} players`,
      headline: `${winner.toUpperCase()} WINS`,
      summary: winningWorm
        ? `${classicScore(winningWorm, frame.play)} points`
        : undefined,
      accent: winningWorm
        ? COLORS[winningWorm.slot % COLORS.length]
        : undefined,
      standings: {
        columns: ["KILLS", "DEATHS", "SCORE"],
        rows: standings.map((item, index) => {
          const seat = frame.seats.find((member) => member.id === item.id);
          return {
            id: item.id,
            placement: index + 1,
            name: seat?.name ?? "Worm",
            color: COLORS[item.slot % COLORS.length]!,
            you: item.id === me,
            tag: seat?.bot ? "AI" : undefined,
            values: [
              String(item.kills),
              String(item.deaths),
              String(classicScore(item, frame.play)),
            ],
          };
        }),
      },
    });
  }
  results.update({
    status: host ? undefined : "Waiting for the host",
    actions:
      host && !display
        ? [
            { id: "lobby", label: "LOBBY" },
            { id: "rematch", label: "REMATCH", primary: true },
          ]
        : [],
  });
  if (firstResults)
    (
      results.actions.querySelector<HTMLButtonElement>("button.is-primary") ??
      results.element.querySelector<HTMLButtonElement>(".fui-results-back")
    )?.focus({ preventScroll: true });
}

export function showMatch(
  ui: RoomUi,
  ctx: RoomContext,
  frame: View,
  { own, selecting }: Pick<OverlayFrame, "own" | "selecting">,
) {
  const world = frame.world;
  if (!world) return;
  const worm = showHud(ui, frame, world, ctx.me);
  showScores(ui, frame, world);
  const current = { ctx, ui, frame, world, worm, selecting, own };
  showLoadoutBar(current);
  const { winner, ended } = showOverlay(current);
  if (ended) showStandings(current, winner);
  ctx.runtime.flush();
}
