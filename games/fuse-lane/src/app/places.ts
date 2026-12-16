import { HOURS, RELAX, SCRATCH } from "../game/action-ids.js";
import {
  SCRATCH_PER_WEEK,
  SCRATCH_PRICE,
  SCRATCH_PRIZES,
} from "../game/credit.js";
import { DURABLES, DURABLE_NAMES } from "../game/data/items.js";
import { GREETINGS, PLACES } from "../game/data/places.js";
import { type FuseLanePlayerView, type FuseLaneView } from "../game/game.js";
import { homePlace, owns, type PlayerState } from "../game/state.js";
import { type PanelModel, type Section } from "./screen-model.js";
import { groceryStock, mealCovered } from "./player-hud.js";
import { actEntry, card, pricedOffer } from "./offers.js";
import { hours, money } from "./labels.js";
import { durableIcon, secondLife, shopCards } from "./shops.js";
import { college, keyNest } from "./school-and-housing.js";
import { bankAccounts, bankLoans, bankMarkets } from "./bank.js";
import { gate, jobHub, workCard } from "./employment.js";

function home(view: FuseLaneView, me: PlayerState, place: number): Section[] {
  return place === homePlace(me.home)
    ? [
        {
          title: "Home",
          info: [
            groceryStock(me).label,
            ...(me.meal > 0 ? [mealCovered] : []),
            `Rest ${me.relax}/50`,
          ].join(" · "),
          cards: [
            card({
              key: "relax",
              title: "Relax",
              detail: "Rest +3 · +2 ☺ once a week",
              hours: hours(HOURS.relax),
              icon: "ui-relax",
              entry: actEntry(view, place, RELAX),
            }),
          ],
        },
        {
          title: "Your belongings",
          items: DURABLES.flatMap((id, index) =>
            owns(me, id)
              ? [{ name: DURABLE_NAMES[id], icon: durableIcon(index) }]
              : [],
          ),
          cards: [],
        },
      ]
    : [
        {
          title: "Not your place",
          info: "You don't live here. Yet.",
          cards: [],
        },
      ];
}
function sale(view: FuseLaneView, me: PlayerState, place: number): Section[] {
  const cards = shopCards(view, me, place);
  if (PLACES[place]!.kind === "grocery") {
    const weeklyLimit = me.scratched >= SCRATCH_PER_WEEK;
    const offer = pricedOffer(
      me,
      SCRATCH_PRICE,
      weeklyLimit ? `${SCRATCH_PER_WEEK} a week` : "",
    );
    cards.push(
      card({
        key: "lottery",
        title: "Scratch card",
        detail: `Top prize ${money(SCRATCH_PRIZES[0].prize)} · 1 in ${Math.round(1000 / SCRATCH_PRIZES.reduce((sum, prize) => sum + prize.odds, 0))} wins something`,
        price: money(SCRATCH_PRICE),
        icon: "ui-happiness",
        entry: actEntry(view, place, SCRATCH),
        ...offer,
        note: offer.note || `${me.scratched} of ${SCRATCH_PER_WEEK} this week`,
      }),
    );
  }
  return [{ title: "For sale", cards }];
}
export function panelFor(
  view: FuseLaneView,
  you: FuseLanePlayerView,
  players: FuseLanePlayerView[],
): PanelModel | undefined {
  const me = you.state,
    place = me.inside;
  if (place < 0 || view.part !== "week" || me.done) return;
  const data = PLACES[place]!;
  let sections: Section[] = [];
  switch (data.kind) {
    case "home":
      sections = home(view, me, place);
      break;
    case "rent":
      sections = keyNest(view, me, place);
      break;
    case "grocery":
    case "food":
    case "clothes":
    case "gadgets":
    case "discount": {
      sections = sale(view, me, place);
      break;
    }
    case "bank":
      sections = [
        bankAccounts(view, me, place),
        bankLoans(view, me, place),
        bankMarkets(view, me, place),
      ];
      break;
    case "jobs":
      sections = jobHub(view, me, players, place);
      break;
    case "college":
      sections = college(view, me, place);
      break;
    case "factory":
    case "port":
      sections = gate(view, me, players, place);
      break;
    case "resale":
      sections = secondLife(view, me, place);
      break;
  }
  const work = workCard(view, me, place);
  if (work) sections.unshift({ title: "Your job", cards: [work] });
  const lines = GREETINGS[place]!;
  return {
    place,
    name: data.name,
    greeting: lines[view.week % lines.length]!,
    keeper: `keeper-${data.id}`,
    sections,
  };
}
