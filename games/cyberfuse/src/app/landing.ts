import { el, createLandingCard, enterSolo } from "fuse-ui";
import { createRoom, validRoomCode } from "fuse-network-fe";
import {
  cyberfuseGame,
  DEFAULT_SETTINGS,
  type CyberfuseSettings,
} from "../game/index.js";
import { roomFailure } from "./session.js";
import type { RoomContext } from "./room.js";
import { guide } from "./controls.js";
import { createDifficulty } from "./difficulty.js";
import { encodeGameplayQuery, decodeGameplayQuery } from "../options/index.js";
import { createBriefing } from "./briefing.js";

const source =
  "https://github.com/andeplane/fuse-games/tree/main/games/cyberfuse";

interface LandingOptions extends Pick<
  RoomContext,
  "app" | "home" | "store" | "names" | "endpoints" | "background"
> {
  header: () => HTMLElement;
  enter: (params: URLSearchParams) => void;
}

export function landing({
  app,
  home,
  store,
  names,
  endpoints,
  background,
  header,
  enter,
}: LandingOptions) {
  let choice: CyberfuseSettings = { ...DEFAULT_SETTINGS, campaign: 1 };
  const couch = el("input");
  couch.type = "checkbox";
  const couchLabel = el("label", "", "cf-local");
  couchLabel.append(
    couch,
    document.createTextNode("Two players on this keyboard"),
  );
  const soloDifficulty = createDifficulty(choice, (s) => {
    choice = s;
    soloDifficulty.update(s, true);
    briefing.update(s, { cooperative: couch.checked });
  });
  const briefing = createBriefing(choice, store, (s) => {
    choice = s;
    soloDifficulty.update(s, true);
    briefing.update(s, { cooperative: couch.checked });
  });
  const card = createLandingCard({
    title: "Cyberfuse",
    tagline: "C-Dogs squad missions and arcade dogfights.",
    howToPlay: guide,
    background,
    soloText: "Deploy",
    soloInBar: true,
    async onCreate() {
      const room = await createRoom(
        endpoints.apiUrl,
        fetch,
        cyberfuseGame.id,
      ).catch((e: unknown) => {
        throw new Error(
          roomFailure(String(e instanceof Error ? e.message : e)),
        );
      });
      store.setItem(names.host(room.code), room.token);
      location.href = home("?room=" + room.code);
    },
    onSolo: () => {
      const params = new URLSearchParams({
        solo: "1",
        mode: choice.mode,
        campaign: String(choice.campaign ?? 0),
        mission: String(choice.startMission ?? 0),
      });
      for (const [k, v] of encodeGameplayQuery(choice.gameplay))
        params.set(k, v);
      if (couch.checked) params.set("local", "2");
      if (choice.loadout?.length)
        params.set("loadout", choice.loadout.join(","));
      enterSolo(window, home("?" + params), enter);
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = home("?room=" + code);
    },
  });
  couch.onchange = () => {
    choice = { ...choice, startMission: 0 };
    briefing.update(choice, { cooperative: couch.checked });
  };
  card.soloDetails.append(couchLabel, briefing.element, soloDifficulty.element);
  const credit = el("footer", "", "cf-credit"),
    original = el("a", "C-Dogs by Ronny Wester"),
    link = el("a", "Cyberfuse source & licenses");
  original.href =
    "https://github.com/cxong/cdogs-sdl/blob/master/doc/README_DATA.md";
  link.href = source;
  credit.append(
    original,
    document.createTextNode(" · Campaigns adapted under CC BY · "),
    link,
  );
  card.element.append(credit);
  app.replaceChildren(header(), card.element);
}

export function initialSettings(
  solo: boolean,
  query: URLSearchParams,
  { store, names }: Pick<RoomContext, "store" | "names">,
): CyberfuseSettings {
  const settings: CyberfuseSettings = {
    ...DEFAULT_SETTINGS,
    campaign: 1,
    display: !solo && store.getItem(names.shared) === "1",
  };
  if (solo) {
    const campaign = Number(query.get("campaign") ?? 1);
    const proposed = {
      ...settings,
      mode: query.get("mode") === "dogfight" ? "dogfight" : "campaign",
      campaign,
      startMission: Number(query.get("mission") ?? 0),
      ...(decodeGameplayQuery(query)
        ? { gameplay: decodeGameplayQuery(query) }
        : {}),
      loadout: query.get("loadout")?.split(",").map(Number) ?? [],
    };
    return cyberfuseGame.seating.parseSettings(proposed) ?? settings;
  }
  return settings;
}
