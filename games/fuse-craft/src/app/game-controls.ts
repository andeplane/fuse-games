import { createAttractScene } from "./attract-scene.js";
import { createBattlefield } from "./battlefield.js";
import { createMatchResults } from "./match-results.js";
import {
  createGameMenu,
  createResultsScreen,
  createRoundControls,
} from "fuse-ui";
import type { CraftApplication } from "./app.js";

const CRAFT_CONTROLS = [
  {
    keys: "Click / tap",
    action:
      "Select your brain, choose Build → Neuron, then select an open hex next to your network",
  },
  {
    keys: "Q W E / A S D",
    action: "Use the command dock. W opens Build from the main commands",
  },
  {
    keys: "Arrow keys · drag · minimap",
    action: "Move around the battlefield. Scroll to zoom",
  },
  { keys: "Shift + click", action: "Queue more buildings" },
  { keys: "Esc", action: "Cancel placement or close a command panel" },
] as const;
const CRAFT_GOAL =
  "Grow a connected network beside resources. Destroy rival brains or hold dominant territory.";
export function createGameControls(app: CraftApplication) {
  const { root, state, dependencies } = app;

  const battlefield = createBattlefield(root, dependencies);
  const attractScene = createAttractScene();
  const controlsOptions = {
    document: root.ownerDocument,
    controls: CRAFT_CONTROLS,
    touchControls: [
      {
        keys: "Tap",
        action:
          "Tap your brain, choose Build → Neuron, then tap an open hex next to your network",
      },
      {
        keys: "Command dock",
        action: "Tap Build, Research or Charge for the selected structure",
      },
      { keys: "Drag / minimap", action: "Move around the battlefield" },
      { keys: "Pinch", action: "Zoom in or out" },
    ],
    goal: CRAFT_GOAL,
  };
  function menuInputChanged(open: boolean) {
    app.pointer.releaseCameraKeys();
    const blocked = open || !!root.ownerDocument.querySelector("dialog[open]");
    battlefield.camera?.setEdgeScroll(!blocked && state.preferences.edgeScroll);
    if (
      !blocked &&
      state.screen === "game" &&
      state.session?.canControl &&
      !state.pending &&
      !state.helpOpen &&
      !results.open
    )
      root
        .querySelector<SVGSVGElement>("#nd-board")
        ?.focus?.({ preventScroll: true });
  }
  const gameMenu = createGameMenu({
    ...controlsOptions,
    onLobby: () => state.online?.lobby(),
    onLeave: () => {
      if (state.session?.view().finished) app.matches.showMenu();
      else {
        state.pending = "leave";
        app.views.render();
      }
    },
    onOpenChange: menuInputChanged,
  });
  const roundControls = createRoundControls(controlsOptions);
  // The result: the shared results screen over the battlefield.
  const results = createResultsScreen({
    document: root.ownerDocument,
    // Online, whoever is not the host still has a way out of the room.
    onBack: () => app.matches.showMenu(),
    backText: "Leave",
    onAction: (id) => {
      if (id === "menu") app.matches.showMenu();
      else if (id === "lobby") state.online?.lobby();
      else if (state.online) state.online.rematch();
      else app.matches.restart();
    },
  });
  const matchResults = createMatchResults(results, dependencies.friends);

  function toggleMute() {
    state.preferences = { ...state.preferences, mute: !state.preferences.mute };
    dependencies.preferences.write(state.preferences);
    dependencies.audio?.configure(state.preferences);
    dependencies.audio?.unlock();
    dependencies.audio?.play("toggle");
    app.views.decorate();
  }
  return {
    battlefield,
    gameMenu,
    controlsOptions,
    matchResults,
    roundControls,
    attractScene,
    menuInputChanged,
    toggleMute,
    results,
  };
}
