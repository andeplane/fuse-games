import {
  defaultPick,
  partyGame,
  partyGames,
  validPick,
  type PartyCommand,
  type PartyConfig,
  type PartyGame,
  type PartyPick,
  type PartySnapshot,
} from "fuse-network-protocol";
import { PORTAL_GAMES, button } from "fuse-ui";
import { PickEditor } from "./pick-editor.js";
import { partyColor, partyDuration, type LobbyTools } from "./lobby-tools.js";

export function createGameGrid(
  tools: LobbyTools,
  board: HTMLElement,
  send: (command: PartyCommand) => void,
  joinLink: (display: boolean) => string,
) {
  const { editor, refreshGrid } = new GameGrid(tools, board, send, joinLink);
  return { editor, refreshGrid };
}

class GameGrid {
  private gridKey = "";
  readonly editor: (index: number) => void;
  constructor(
    private readonly tools: LobbyTools,
    private readonly board: HTMLElement,
    send: (command: PartyCommand) => void,
    private readonly joinLink: (display: boolean) => string,
  ) {
    this.editor = new PickEditor(tools, send, (index, apply) =>
      this.managePick(index, apply),
    ).editor;
  }

  private tile(game: PartyGame, pick: PartyPick, index?: number) {
    const { doc, el } = this.tools;
    const portal = PORTAL_GAMES.find((p) => p.id === game.id);
    const card = button("", "party-tile", doc);
    card.dataset.game = game.id;
    card.style.setProperty(
      "--party-accent",
      portal?.accent ?? partyColor(index ?? 0),
    );
    const image = el("img");
    image.src = new URL(
      "../" + (portal?.screenshot ?? `gallery/${game.id}.jpg`),
      this.joinLink(false),
    ).href;
    image.alt = "";
    image.draggable = false;
    const stamp = el("span", partyDuration(pick, game), "party-length");
    card.append(image, stamp);
    if (index !== undefined && !this.tools.state.config.trailingPicks)
      card.append(el("span", String(index + 1), "party-number"));
    card.append(
      el("strong", game.name),
      el("small", game.presets.find((p) => p.id === pick.preset)?.label),
    );
    return card;
  }

  private chooseGame(replace?: number) {
    const { el, count, change, open } = this.tools;
    const { config } = this.tools.state;
    const pool = el("div", "", "party-grid");
    for (const game of partyGames) {
      if (
        !game.counts.includes(count()) ||
        config.picks.some((p) => p.gameId === game.id)
      )
        continue;
      const pick = defaultPick(game.id, count());
      const card = this.tile(game, pick);
      card.onclick = () => {
        const picks = [...config.picks];
        picks[replace ?? picks.length] = pick;
        change({ ...config, picks });
      };
      pool.append(card);
    }
    const hint = el(
      "p",
      `Showing games for ${count()} players.` +
        (partyGames.some((game) => !game.counts.includes(count()))
          ? " Fuseball and Fuse Volley need two or four players."
          : ""),
    );
    open(replace === undefined ? "Add a game" : "Swap game", [hint, pool]);
  }

  private managePick(index: number, apply?: () => void) {
    const { el, count, change, control } = this.tools;
    const { config } = this.tools.state;
    const original = config.picks[index]!;
    const actions = el("div", "", "party-edit-actions");
    if (apply) actions.append(control("Apply to Cup", apply));
    const swap = control("Swap game", () => this.chooseGame(index));
    const remove = control("Remove", () =>
      change({
        ...config,
        picks: config.picks.filter((_, i) => i !== index),
      }),
    );
    remove.disabled =
      config.picks.length <= Math.max(2, config.homePicks ? count() : 0);
    actions.append(swap, remove);
    if (!config.trailingPicks) {
      const move = (by: number) => {
        const picks = [...config.picks];
        picks.splice(index, 1);
        picks.splice(index + by, 0, original);
        change({ ...config, picks });
      };
      const earlier = control("Earlier", () => move(-1));
      const later = control("Later", () => move(1));
      earlier.disabled = index === 0;
      later.disabled = index === config.picks.length - 1;
      actions.append(earlier, later);
    }
    return actions;
  }

  // Joining can invalidate several doubles games simultaneously. Repair them
  // in one explicit host edit, retaining every still-playable choice.
  readonly fitGroup = () => {
    const { count, change } = this.tools;
    const { config } = this.tools.state;
    const size = Math.max(config.picks.length, config.homePicks ? count() : 0);
    const replacements = partyGames.filter(
      (game) =>
        game.counts.includes(count()) &&
        !config.picks.some((pick) => pick.gameId === game.id),
    );
    const picks = Array.from({ length: size }, (_, index) => {
      const old = config.picks[index];
      if (old && partyGame(old.gameId)?.counts.includes(count())) {
        const fits: boolean = validPick(old, count());
        if (fits) return old;
        // Doubles partners rotate in sets of three.
        return { ...old, rounds: defaultPick(old.gameId, count()).rounds };
      }
      return defaultPick(replacements.shift()!.id, count());
    });
    change({ ...config, picks });
  };

  private homeBadge(
    owner: PartySnapshot["players"][number] | undefined,
    selfId: string,
  ) {
    const { el } = this.tools;
    const badge = el(
      "span",
      owner
        ? owner.id === selfId
          ? "Your pick"
          : owner.name
        : this.tools.state.display
          ? "Open"
          : "Claim game",
      "party-home",
    );
    if (owner) badge.style.setProperty("--party-owner", partyColor(owner.slot));
    return badge;
  }

  private appendGames(
    valid: boolean,
    config: PartyConfig,
    players: PartySnapshot["players"],
    selfId: string,
  ) {
    const { el, count } = this.tools;
    for (const [index, original] of config.picks.entries()) {
      const owner = players.find((p) => p.home?.gameId === original.gameId);
      const pick = owner?.home ?? original;
      const card = this.tile(partyGame(pick.gameId)!, pick, index);
      if (!validPick(original, count())) {
        card.append(el("span", "Needs a change", "party-mismatch"));
      } else if (config.homePicks) {
        card.append(this.homeBadge(owner, selfId));
      }
      card.disabled = !valid;
      card.onclick = () => this.editor(index);
      this.board.append(card);
    }
  }

  private appendControls(valid: boolean, config: PartyConfig) {
    const { el, host, control } = this.tools;
    if (host() && !valid)
      this.board.append(
        control("Fit to group", this.fitGroup, "fui-button-primary"),
      );
    else if (host() && config.picks.length < 6) {
      const add = control("Add game", () => this.chooseGame(), "party-add");
      add.prepend(el("span", "+"));
      this.board.append(add);
    }
  }

  readonly refreshGrid = (valid: boolean) => {
    const { doc } = this.tools;
    const { config, players, selfId } = this.tools.state;
    const key = JSON.stringify([
      config,
      this.tools.state.hostId,
      selfId,
      players.map((p) => [p.id, p.home, p.slot, p.name]),
    ]);
    if (key === this.gridKey) return;
    this.gridKey = key;
    const current = doc.activeElement;
    const focus = this.board.contains(current)
      ? current?.getAttribute("data-game")
      : null;
    this.board.replaceChildren();
    this.appendGames(valid, config, players, selfId);
    this.appendControls(valid, config);
    if (focus)
      this.board
        .querySelector<HTMLButtonElement>(`[data-game="${focus}"]`)
        ?.focus();
  };
}
