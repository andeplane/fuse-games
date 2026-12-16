import {
  partyGame,
  validPick,
  type PartyCommand,
  type PartyConfig,
  type PartyGame,
  type PartyPick,
  type PartySnapshot,
} from "fuse-network-protocol";
import { partyDuration, plural, type LobbyTools } from "./lobby-tools.js";

export class PickEditor {
  constructor(
    private readonly tools: LobbyTools,
    private readonly send: (command: PartyCommand) => void,
    private readonly managePick: (
      index: number,
      apply?: () => void,
    ) => HTMLElement,
  ) {}
  private pickFields(game: PartyGame, pick: PartyPick, content: HTMLElement[]) {
    const { el, count, field, selector } = this.tools;
    const length = selector(
      [
        { id: "count", label: plural(game.unit, 2) },
        { id: "time", label: "minutes" },
      ],
      pick.minutes ? "time" : "count",
    );
    const counters = Array.from({ length: 30 }, (_, i) => ({
      id: String(i + 1),
      label: String(i + 1),
    }));
    const units = selector(
      counters.filter(({ id }) =>
        validPick({ ...pick, rounds: Number(id) }, count()),
      ),
      String(pick.rounds),
    );
    const minutes = selector(counters, String(pick.minutes || 10));
    const formats = selector(game.presets, pick.preset);
    const row = el("div", "", "party-length-fields");
    if (game.timed) row.append(field("Play by", length));
    const roundField = field(plural(game.unit, 2), units);
    const minuteField = field("Minutes", minutes);
    row.append(roundField, minuteField);
    const tip = el("p");
    const update = () => {
      const timed = game.timed && length.value === "time";
      roundField.hidden = timed;
      minuteField.hidden = !timed;
      tip.textContent = timed
        ? "Finish the round in progress when time is up."
        : units.options.length < 30
          ? "Play in sets of three so everyone partners once."
          : "Every completed " + game.unit + " counts, including ties.";
    };
    length.onchange = update;
    update();
    content.push(row, tip, field("Rules", formats));
    const draft = (): PartyPick => ({
      ...pick,
      rounds: Number(units.value),
      minutes:
        game.timed && length.value === "time" ? Number(minutes.value) : 0,
      preset: formats.value,
    });

    return draft;
  }

  readonly editor = (index: number) => {
    const { el, host, open } = this.tools;
    const { config, players, selfId, display, lobbyGeneration } =
      this.tools.state;
    const original = config.picks[index]!;
    const owner = players.find((p) => p.home?.gameId === original.gameId);
    const pick = owner?.home ?? original;
    const game = partyGame(pick.gameId)!;
    const claim =
      config.homePicks && !display && (!owner || owner.id === selfId);
    const content = [
      el("strong", game.goal),
      el("p", game.keys + "."),
      el("p", game.touch + "."),
    ];
    if (owner) content.push(el("p", `${owner.name} is defending this game.`));
    if (!claim && (!host() || owner)) {
      content.push(
        el(
          "p",
          `${partyDuration(pick, game)} · ${game.presets.find((p) => p.id === pick.preset)?.label}`,
        ),
      );
      if (host()) content.push(this.managePick(index));
      open(game.name, content, undefined, game.id);
      return;
    }
    this.editPick({
      game,
      pick,
      content,
      index,
      claim,
      owner,
      config,
      lobbyGeneration,
    });
  };

  private editPick({
    game,
    pick,
    content,
    index,
    claim,
    owner,
    config,
    lobbyGeneration,
  }: {
    game: PartyGame;
    pick: PartyPick;
    content: HTMLElement[];
    index: number;
    claim: boolean;
    owner: PartySnapshot["players"][number] | undefined;
    config: PartyConfig;
    lobbyGeneration: PartySnapshot["lobbyGeneration"];
  }) {
    const { dialog, host, count, change, control, open } = this.tools;
    const draft = this.pickFields(game, pick, content);
    const apply = () =>
      change({
        ...config,
        picks: config.picks.map((p, i) => (i === index ? draft() : p)),
      });
    const confirm = claim
      ? control(
          owner ? "Update pick" : "Claim",
          () => {
            const pick = draft();
            if (!validPick(pick, count())) return;
            dialog.dialog.close();
            this.send({ type: "home", pick, lobbyGeneration });
          },
          "fui-button-primary",
        )
      : control("Apply", apply, "fui-button-primary");
    if (host())
      content.push(this.managePick(index, claim && !owner ? apply : undefined));
    open(game.name, content, confirm, game.id);
  }
}
