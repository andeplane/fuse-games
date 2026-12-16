import { useCallback, useEffect, useRef, useState } from "react";
import { SYSTEM32_LOCATION } from "../disk/diskEntries";
import { DRIVE_A, driveOf, MY_COMPUTER } from "../disk/diskPath";
import {
  CLIPPY_PORN_HELP,
  FLOPPY_JOKE_LOCATION,
  PASSWORD_DIALOG_TITLE,
  PASSWORD_HINT_AFTER,
  PASSWORD_INCORRECT_MESSAGE,
  RICKROLL_TITLE,
} from "../disk/floppy";
import type { WindowContent } from "../state/appState";
import {
  namespaceAncestors,
  namespaceParent,
  namespaceExists,
  namespaceName,
  parseNamespaceAddress,
} from "./shellNamespace";
import type { ExplorerServices } from "./useExplorerServices";
export const ADDRESS_NOT_FOUND_TITLE = "Explorer";

export function addressNotFoundMessage(text: string): string {
  return `Cannot find '${text}'. Make sure the path is correct and try again.`;
}

/** Where the network password box is: asking, then the two beats of a logon that worked. */
export type PasswordPrompt = { phase: "asking" | "connecting" | "granted" };

/** What A:\\porn's only file opens: the Media Player, playing the real thing. */
export const RICKROLL_PLAYER: WindowContent = {
  kind: "mediaplayer",
  file: RICKROLL_TITLE,
  stream: "rickroll",
};

/** A:\\porn itself or anything under it. */
export function isInJokeFolder(location: string): boolean {
  return (
    location === FLOPPY_JOKE_LOCATION ||
    location.startsWith(`${FLOPPY_JOKE_LOCATION}/`)
  );
}

function useDriveSeek(
  location: string,
  { deps, playSystemSound }: ExplorerServices,
) {
  // The floppy seeks when A: is entered from another drive; a subfolder of A: is already spinning.
  const [seeking, setSeeking] = useState(false);
  const seekToken = useRef(0);
  const seek = useCallback(
    (next: string) => {
      if (driveOf(next) === "A" && driveOf(location) !== "A") {
        // The drive spins up and seeks (Control Panel > Sounds, "Floppy drive") while the listing waits.
        playSystemSound("floppy");
        const token = (seekToken.current += 1);
        setSeeking(true);
        void deps.floppySeek().finally(() => {
          if (seekToken.current === token) setSeeking(false);
        });
      } else if (driveOf(next) !== undefined) {
        // Any other folder or drive: one short head seek (the Desktop, My Computer and the like have no disk).
        playSystemSound("seek");
      }
    },
    [deps, location, playSystemSound],
  );
  return { seeking, seek };
}
function useFloppyPassword(
  { deps, commands, assistantDispatch }: ExplorerServices,
  navigate: (target: string) => void,
  setPassword: (state: PasswordPrompt | null) => void,
) {
  const submitPassword = useCallback(
    (text: string): "granted" | "denied" => {
      if (deps.jokeGate.tryPassword(text) === "denied") {
        commands.showError(PASSWORD_DIALOG_TITLE, PASSWORD_INCORRECT_MESSAGE);
        // Every third wrong guess, the paperclip notices.
        if (deps.jokeGate.failures() % PASSWORD_HINT_AFTER === 0)
          assistantDispatch({
            type: "say",
            text: CLIPPY_PORN_HELP,
            mood: "idea",
          });
        return "denied";
      }
      setPassword({ phase: "connecting" });
      void deps
        .logonPause("connecting")
        .then(() => {
          setPassword({ phase: "granted" });
          return deps.logonPause("granted");
        })
        .then(() => {
          setPassword(null);
          navigate(FLOPPY_JOKE_LOCATION);
          // The folder's only file plays by itself, as if someone had double-clicked it.
          commands.open(RICKROLL_PLAYER);
        });
      return "granted";
    },
    [deps, commands, assistantDispatch, navigate, setPassword],
  );
  return submitPassword;
}
export function useExplorerNavigation(
  windowId: string,
  location: string,
  services: ExplorerServices,
) {
  const { dispatch, deps, commands, manifest, system32 } = services;
  const [history, setHistory] = useState<{ back: string[]; forward: string[] }>(
    { back: [], forward: [] },
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set([MY_COMPUTER]),
  );
  const [password, setPassword] = useState<PasswordPrompt | null>(null);
  const { seeking, seek } = useDriveSeek(location, services);
  const tree = manifest.status === "ready" ? manifest.tree : undefined;
  const system32Present = system32.present;
  const setLocation = useCallback(
    (next: string) =>
      dispatch({
        type: "patch",
        id: windowId,
        patch: (window) =>
          window.kind === "explorer" ? { ...window, location: next } : window,
      }),
    [dispatch, windowId],
  );

  // A:\\porn and anything under it stay behind the password, however they are reached: a double click,
  // the address bar, Back, the folders tree or a window restored from an earlier visit.
  const lockedOut = useCallback(
    (target: string) => isInJokeFolder(target) && !deps.jokeGate.isUnlocked(),
    [deps.jokeGate],
  );
  const restoredInside = lockedOut(location);
  useEffect(() => {
    if (!restoredInside) return;
    setLocation(DRIVE_A);
    setPassword({ phase: "asking" });
  }, [restoredInside, setLocation]);

  const go = useCallback(
    (next: string, record: boolean) => {
      if (next === location) return;
      if (lockedOut(next)) {
        setPassword({ phase: "asking" });
        return;
      }
      if (record)
        setHistory((current) => ({
          back: [...current.back, location],
          forward: [],
        }));
      setSelected(null);
      setLocation(next);
      // The tree opens down to the folder being shown, as Explorer's does.
      setExpanded((current) => {
        const above = namespaceAncestors(next).slice(0, -1);
        if (above.every((ancestor) => current.has(ancestor))) return current;
        return new Set([...current, ...above]);
      });
      seek(next);
    },
    [location, setLocation, lockedOut, seek],
  );

  const navigate = useCallback((next: string) => go(next, true), [go]);

  /** Moves `steps` places through the history: negative is Back, positive is Forward. */
  const travel = useCallback(
    (steps: number) => {
      const trail = [...history.back, location, ...history.forward];
      const index = history.back.length + steps;
      const target = trail[index];
      if (target === undefined) return;
      setHistory({
        back: trail.slice(0, index),
        forward: trail.slice(index + 1),
      });
      go(target, false);
    },
    [history, location, go],
  );
  const back = useCallback(() => travel(-1), [travel]);
  const forward = useCallback(() => travel(1), [travel]);

  const parent = namespaceParent(location);
  const up = useCallback(() => {
    if (parent !== undefined) navigate(parent);
  }, [parent, navigate]);

  const openAddress = useCallback(
    (text: string) => {
      const parsed = parseNamespaceAddress(text);
      if (
        parsed !== undefined &&
        namespaceExists(parsed, tree) &&
        (parsed !== SYSTEM32_LOCATION || system32Present)
      )
        navigate(parsed);
      else
        commands.showError(
          ADDRESS_NOT_FOUND_TITLE,
          addressNotFoundMessage(text.trim()),
        );
    },
    [tree, system32Present, navigate, commands],
  );
  const stepsFrom = (trail: readonly string[], direction: 1 | -1) =>
    trail.map((place, index) => ({
      label: namespaceName(place),
      onSelect: () => travel(direction * (index + 1)),
    }));
  const backSteps = stepsFrom([...history.back].reverse(), -1);
  const forwardSteps = stepsFrom(history.forward, 1);
  const submitPassword = useFloppyPassword(services, navigate, setPassword);
  return {
    selected,
    setSelected,
    expanded,
    setExpanded,
    history,
    navigate,
    openAddress,
    parent,
    up,
    back,
    forward,
    backSteps,
    forwardSteps,
    seeking,
    password,
    submitPassword,
    cancelPassword: () => setPassword(null),
  };
}
