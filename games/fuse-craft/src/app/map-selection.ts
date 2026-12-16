import { loadMap } from "../engine/index.js";
import type { CraftApplication } from "./app.js";

export class MapSelection {
  private readonly app: CraftApplication;

  constructor(app: CraftApplication) {
    this.app = app;
  }

  async loadCatalog() {
    const app = this.app;
    const { state, dependencies } = app;

    app.matches.cancelLoads();
    const token = state.generation;
    state.aborter = new AbortController();
    state.catalog = { status: "loading" };
    state.tutorialError = null;
    state.mapState = null;
    app.views.render();
    try {
      const value = await dependencies.maps.list(state.aborter.signal);
      if (
        state.disposed ||
        token !== state.generation ||
        state.screen !== "setup"
      )
        return;
      state.catalog = { status: "ready", value };
      if (
        !state.selectedId ||
        !value.some((item) => item.id === state.selectedId)
      )
        state.selectedId = value[0]?.id ?? null;
      app.views.render();
      if (state.selectedId) await this.loadSelectedMap(state.selectedId);
    } catch (error) {
      if (
        state.disposed ||
        token !== state.generation ||
        state.screen !== "setup"
      )
        return;
      state.catalog = {
        status: "error",
        message:
          error instanceof Error
            ? error.message
            : "The map catalog could not be loaded.",
      };
      app.views.render();
    }
  }

  async loadSelectedMap(id: string) {
    const app = this.app;
    const { state, dependencies } = app;

    app.matches.cancelLoads();
    const token = state.generation;
    state.aborter = new AbortController();
    state.selectedId = id;
    state.selectedSlot = 0;
    state.mapState = { status: "loading" };
    state.tutorialError = null;
    state.launchError = null;
    app.views.render();
    try {
      const raw = await dependencies.maps.load(id, state.aborter.signal);
      const value = loadMap(raw);
      if (
        state.disposed ||
        token !== state.generation ||
        state.screen !== "setup"
      )
        return;
      state.mapState = { status: "ready", value };
      state.selectedSlot = value.spawns[0]?.slot ?? 0;
      app.views.render();
    } catch (error) {
      if (
        state.disposed ||
        token !== state.generation ||
        state.screen !== "setup"
      )
        return;
      state.mapState = {
        status: "error",
        message:
          error instanceof Error ? error.message : "This map is invalid.",
      };
      app.views.render();
    }
  }
}
