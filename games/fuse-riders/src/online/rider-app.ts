import type { RiderPage } from "./ui.js";
import { RiderSession } from "./rider-session.js";
import { RiderEntry } from "./rider-entry.js";
import { RiderArena } from "./rider-arena.js";
import { RiderLobby } from "./rider-lobby.js";
import { RiderLayout } from "./rider-layout.js";
import { RiderMenu } from "./rider-menu.js";
import { RiderResults } from "./rider-results.js";
import { RiderMembers } from "./rider-members.js";
import { RiderActions } from "./rider-actions.js";
import { RiderUpdates } from "./rider-updates.js";
import { RiderNetwork } from "./rider-network.js";
import { RiderDialogs } from "./rider-dialogs.js";
import { RiderInput } from "./rider-input.js";
import { RiderDisplay } from "./rider-display.js";

export class RiderApp {
  readonly page: RiderPage;
  readonly session: RiderSession;
  readonly entry: RiderEntry;
  readonly arena: RiderArena;
  readonly lobby: RiderLobby;
  readonly layout: RiderLayout;
  readonly menu: RiderMenu;
  readonly results: RiderResults;
  readonly members: RiderMembers;
  readonly actions: RiderActions;
  readonly updates: RiderUpdates;
  readonly network: RiderNetwork;
  readonly dialogs: RiderDialogs;
  readonly input: RiderInput;
  readonly display: RiderDisplay;

  constructor(page: RiderPage) {
    this.page = page;
    this.session = new RiderSession(this);
    this.entry = new RiderEntry(this);
    this.arena = new RiderArena(this);
    this.lobby = new RiderLobby(this);
    this.layout = new RiderLayout(this);
    this.menu = new RiderMenu(this);
    this.results = new RiderResults(this);
    this.members = new RiderMembers(this);
    this.actions = new RiderActions(this);
    this.updates = new RiderUpdates(this);
    this.network = new RiderNetwork(this);
    this.dialogs = new RiderDialogs(this);
    this.input = new RiderInput(this);
    this.display = new RiderDisplay(this);
    this.display.start();
  }
}
