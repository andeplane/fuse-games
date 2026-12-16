import { BOLD } from "../irc/format";
import {
  CCBS_SOURCE,
  describe,
  findTournament,
  latest,
  playerRecord,
  podium,
  ranked,
  seasons,
} from "./ccbs";

export function ccbsReplies(text: string): string[] {
  const [command = "", ...rest] = text.trim().split(/\s+/);
  const arg = rest.join(" ");
  const out: string[] = [];
  switch (command.toLowerCase()) {
    case "!siste":
    case "!last": {
      const last = latest();
      if (last) out.push(`${BOLD}${describe(last)}${BOLD}`, podium(last, 3));
      break;
    }
    case "!turnering":
    case "!t":
    case "!tournament": {
      const found = arg ? findTournament(arg) : undefined;
      if (found) out.push(`${BOLD}${describe(found)}${BOLD}`, podium(found, 5));
      else
        out.push(
          `Fant ingen turnering for "${arg}". Prøv f.eks. !t cc 3 2004, !t reunion, !t nm05 single`,
        );
      break;
    }
    case "!spiller":
    case "!player": {
      const record = arg ? playerRecord(arg) : undefined;
      if (record) {
        const best = record.best
          ? ` Best: ${record.best.rank}. plass, ${record.best.tournament.name} (${record.best.tournament.date}).`
          : "";
        out.push(
          `${record.name}: ${record.events} rangerte turneringer, ${record.wins} seier(e), ${record.podiums} pallplass(er).${best}`,
        );
      } else out.push(`Fant ingen spiller "${arg}" i resultatlistene.`);
      break;
    }
    case "!sesonger":
    case "!seasons":
      out.push(`Sesonger: ${seasons().join(", ")}`);
      break;
    case "!vinnere":
    case "!winners": {
      const season = arg.toLowerCase();
      const events = ranked().filter(
        (t) => season.length > 0 && t.season.toLowerCase().includes(season),
      );
      if (events.length === 0)
        out.push("Bruk: !vinnere <sesong>, f.eks. !vinnere challenge cup 2003");
      else
        out.push(
          events.map((t) => `${t.name}: ${t.top[0]?.[0] ?? "?"}`).join(" | "),
        );
      break;
    }
    case "!ccbs":
    case "!help":
      out.push(
        "Kommandoer: !siste, !t <turnering>, !spiller <nick>, !sesonger, !vinnere <sesong>",
        `Kilde: ${CCBS_SOURCE}`,
      );
      break;
  }
  return out;
}
