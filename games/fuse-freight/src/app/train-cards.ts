import { el } from "fuse-ui";
import { seatColor } from "../render/palette.js";
import { type Card } from "./presenter.js";
import type { GameRoom } from "./depot-room.js";
import { setText } from "./page-services.js";

export function createTrainCards(game: GameRoom) {
  // ---- the HUD ----
  const pulled = new Map<string, { carrying: number; score: number }>();
  let cardRound = "";
  function beginRound(round: string): void {
    if (round !== cardRound) pulled.clear();
    cardRound = round;
  }
  const cards = new Map<string, Record<string, HTMLElement>>();
  function cardForDriver(c: Card) {
    let card = cards.get(c.id);
    if (!card) {
      const root = el("article", "", "ff-card");
      card = {
        root,
        icon: game.notice.icon(c.slot),
        tag: el("b", "", "ff-card-tag"),
        name: el("span", "", "ff-card-name"),
        score: el("b", "", "ff-card-score"),
        carry: el("span", "", "ff-card-carry"),
        wins: el("span", "", "ff-card-wins"),
      };
      const label = el("span", "", "ff-card-label");
      label.append(card.tag!, card.name!);
      const numbers = el("span", "", "ff-card-numbers");
      numbers.append(card.score!, card.carry!);
      root.append(card.icon!, label, numbers, card.wins!);
      cards.set(c.id, card);
    }
    return card;
  }

  function trackCargo(c: Card, root: HTMLElement) {
    // Wagons gone without a delivery were stolen: the card flashes, so the victim notices from anywhere.
    const was = pulled.get(c.id);
    if (was && c.carrying < was.carrying && c.score === was.score) {
      root.classList.remove("robbed");
      void root.offsetWidth;
      root.classList.add("robbed");
    }
    pulled.set(c.id, { carrying: c.carrying, score: c.score });
  }

  const renderCards = (list: Card[]) => {
    for (const [id, card] of cards)
      if (!list.some((c) => c.id === id)) {
        card.root!.remove();
        cards.delete(id);
      }
    list.forEach((c, index) => {
      const card = cardForDriver(c);
      const root = card.root!;
      // Up to three cards on each side of the clock, in seat order.
      const side =
        index < Math.ceil(list.length / 2)
          ? game.arena.cardsLeft
          : game.arena.cardsRight;
      if (root.parentElement !== side) side.append(root);
      updateCard(card, c);
      trackCargo(c, root);
    });
  };
  return { beginRound, renderCards };
}

function updateCard(card: Record<string, HTMLElement>, c: Card) {
  const root = card.root!;
  root.style.setProperty("--c", seatColor(c.slot));
  root.style.order = String(c.slot);
  root.dataset.state = c.state;
  root.classList.toggle("you", c.you);
  root.classList.toggle("away", c.away);
  root.classList.toggle("full", c.full);
  root.classList.toggle("lead", c.place === 1 && c.score > 0);
  setText(card.tag!, c.you ? "YOU" : c.tag);
  setText(card.name!, c.name);
  setText(card.score!, String(c.score).padStart(2, "0"));
  setText(card.carry!, c.full ? "FULL" : c.carrying ? `+${c.carrying}` : "");
  setText(card.wins!, c.wins ? "♛".repeat(Math.min(3, c.wins)) : "");
}
