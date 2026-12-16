import { renderWithProviders } from "./renderWithProviders";
import type { FakeSoundService } from "./soundService";
import { Desktop } from "../desktop/Desktop";
import type { StartMenuRegistration } from "../desktop/startMenuRegistry";
import {
  START_MENU_REGISTRATIONS,
  StartMenuRegistryContext,
} from "../desktop/startMenuRegistry";
import type { AppState, WindowState } from "../state/appState";
export const explorerAt = (location: string) =>
  ({ kind: "explorer", location }) as const;

/** What the drives were heard doing; the start-up chime the desktop plays on mount is not theirs. */
export function driveSounds(sounds: FakeSoundService): string[] {
  return sounds.plays
    .map((play) => play.event)
    .filter((event) => event === "floppy" || event === "seek");
}

export function windowsOf(store: { load: () => AppState }): WindowState[] {
  return store.load().windows;
}

/** Replace the installed shell shortcuts with a recording pair for the desktop listing test. */
export function renderWithShellShortcuts(opened: string[], location: string) {
  const installed: StartMenuRegistration[] = [
    {
      slot: "programs",
      id: "network-neighborhood",
      label: "Network Neighborhood",
      icon: "network",
      open: () => opened.push("network"),
    },
    {
      slot: "programs",
      id: "recycle-bin",
      label: "Recycle Bin",
      icon: "recycle",
      open: () => opened.push("recycle"),
    },
    // Registered but not in this build: no folder for it.
    { slot: "programs", id: "network", label: "Network", icon: "network" },
  ];
  renderWithProviders(
    <StartMenuRegistryContext.Provider
      value={[
        // This build's own Network Neighborhood gives way to the recording one.
        ...START_MENU_REGISTRATIONS.filter(
          (entry) => entry.id !== "network-neighborhood",
        ),
        ...installed,
      ]}
    >
      <Desktop />
    </StartMenuRegistryContext.Provider>,
    { initialOpen: [explorerAt(location)] },
  );
}
