import { useCallback, useContext, useEffect, useRef, useState } from "react";

import { DefragRunner } from "../defrag/DefragRunner";
import {
  POP_OUT_HINT,
  POP_OUT_LABEL,
  useGamePopOut,
} from "../fusegames/FuseGameWindow";
import { FuseGamesContext } from "../fusegames/registry";
import type { WindowState } from "../state/appState";
import { WinampPlayer } from "../winamp/WinampPlayer";
import { DesktopDialogs } from "./DesktopDialogs";
import { useWindowCommands } from "../windows/useWindowCommands";
import { WindowChrome } from "../windows/WindowChrome";
import { assignSlots, clampRect } from "../windows/windowManager";
import { WindowManagerContext } from "../windows/windowManagerContext";
import { WindowsDepsContext } from "../windows/windowsDepsContext";

import { DisplayViewportContext } from "./displayViewportContext";
import { FRIENDS_WINDOW_SIZE, windowMeta } from "./windowMeta";

import { WindowContent } from "./WindowContent";

export type WindowHostProps = {
  windows: WindowState[];
  activeId: string | null;
};

function useFrameEnvironment(windows: WindowState[], activeId: string | null) {
  const display = useContext(DisplayViewportContext);
  const games = useContext(FuseGamesContext);
  const { WindowFrame } = useContext(WindowsDepsContext);
  const manager = useContext(WindowManagerContext);
  const { pruneRects } = manager;
  const commands = useWindowCommands();
  // Each game window's iframe, so the title bar's Pop out can read where the game has navigated to.
  const gameFrames = useRef(new Map<string, HTMLIFrameElement>());
  const setGameFrame = useCallback(
    (windowId: string, element: HTMLIFrameElement | null) => {
      if (element) gameFrames.current.set(windowId, element);
      else gameFrames.current.delete(windowId);
    },
    [],
  );
  const frameFor = useCallback(
    (windowId: string) => gameFrames.current.get(windowId) ?? null,
    [],
  );
  const popOut = useGamePopOut(frameFor);
  const winampIndex = windows.findIndex((window) => window.kind === "winamp");
  const winamp = windows[winampIndex];
  // Where an undragged window sits is fixed when it opens, not read off the stacking order (`assignSlots`).
  // Derived during render, so a new window is placed on its first paint.
  const [storedSlots, setStoredSlots] = useState(() =>
    assignSlots(
      {},
      windows.map((window) => window.id),
    ),
  );
  const slots = assignSlots(
    storedSlots,
    windows.map((window) => window.id),
  );
  if (slots !== storedSlots) setStoredSlots(slots);
  // Frames are drawn in the order of their steps, which a focus never changes, and stacked by `zIndex` alone.
  // Drawn in stacking order, raising a window moved its element in the document: the browser drops the click
  // of a press whose target was moved (so Close on a background window did nothing), and a moved iframe loads
  // its page again, a game out of the room it was in.
  const frames = windows
    .map((window, index) => ({ window, index }))
    .sort(
      (a, b) =>
        (slots[a.window.id] ?? a.index) - (slots[b.window.id] ?? b.index),
    );
  // Window ids are reused after a close; forget the old rectangle so the next window with that id opens at its own size.
  useEffect(
    () => pruneRects(windows.map((window) => window.id)),
    [windows, pruneRects],
  );

  // Message boxes are modal: the top-most one has the focus and every window under it looks inactive.
  const dialogs = windows.filter(
    (window): window is Extract<WindowState, { kind: "dialog" }> =>
      window.kind === "dialog",
  );
  const modalId = dialogs[dialogs.length - 1]?.id;
  const focusedId = modalId ?? activeId;

  return {
    windows,
    display,
    games,
    WindowFrame,
    manager,
    commands,
    setGameFrame,
    popOut,
    winampIndex,
    winamp,
    slots,
    frames,
    dialogs,
    modalId,
    focusedId,
  };
}
type FrameEnvironment = ReturnType<typeof useFrameEnvironment>;
type Frame = FrameEnvironment["frames"][number];
function frameRect(
  { windows, slots, manager }: FrameEnvironment,
  { window, index }: Frame,
  meta: ReturnType<typeof windowMeta>,
) {
  const { rectFor, compact, rects, viewport } = manager;
  let rect = rectFor(
    window.id,
    slots[window.id] ?? index,
    meta.size,
    !meta.resizable,
  );
  if (window.kind === "im" && !compact && !rects[window.id]) {
    const contactIndex = windows.findIndex((entry) => entry.kind === "friends");
    const contacts = windows[contactIndex];
    if (contacts) {
      const list = rectFor(
        contacts.id,
        slots[contacts.id] ?? contactIndex,
        FRIENDS_WINDOW_SIZE,
      );
      rect = clampRect(
        { ...rect, x: list.x + list.width + 8, y: list.y },
        viewport,
      );
    }
  }
  return rect;
}
function renderFrame(environment: FrameEnvironment, entry: Frame) {
  const {
    display,
    games,
    WindowFrame,
    manager,
    commands,
    setGameFrame,
    popOut,
    focusedId,
    modalId,
  } = environment;
  const { window, index } = entry;
  const { setRect, compact } = manager;
  if (
    (window.minimized && window.kind !== "im") ||
    window.kind === "winamp" ||
    window.kind === "dialog"
  )
    return null;
  const meta = windowMeta(window, games);
  const active = window.id === focusedId;
  const activate = () => {
    if (!active && modalId === undefined) commands.focus(window.id);
  };
  // On a phone every resizable window fills the screen; the stored `maximized` flag is left
  // alone so the window floats again where there is room (a rotated tablet, a desktop).
  const maximized = meta.resizable && (window.maximized || compact);
  const resizable = meta.resizable && !compact;
  const rect = frameRect(environment, entry, meta);
  const frame = (
    <WindowFrame
      key={window.id}
      id={window.id}
      rect={rect}
      maximized={maximized}
      resizable={resizable}
      scale={display?.scale ?? 1}
      active={active}
      zIndex={10 + index}
      onFocus={activate}
      onRectChange={(rect) => setRect(window.id, rect)}
    >
      <WindowChrome
        title={meta.title}
        icon={meta.icon}
        active={active}
        maximized={maximized}
        resizable={resizable}
        onMinimize={() => commands.minimize(window.id)}
        onToggleMaximize={() => commands.toggleMaximize(window.id)}
        onClose={() => commands.close(window.id)}
        onActivate={activate}
        extraTitleButtons={
          window.kind === "fusegame" && games.find(window.gameId) ? (
            <button
              type="button"
              className="title-pop-out"
              aria-label={POP_OUT_LABEL}
              title={POP_OUT_HINT}
              onClick={() => popOut(window.id, window.gameId)}
            >
              ↗
            </button>
          ) : undefined
        }
      >
        <WindowContent
          window={window}
          active={active}
          onGameFrame={setGameFrame}
        />
      </WindowChrome>
    </WindowFrame>
  );
  // Keep private drafts and account guards alive while minimized. react-rnd's
  // bounds="parent" needs a real desktop-sized box, including after restore.
  return window.kind === "im" ? (
    <div
      key={window.id}
      className="pointer-events-none absolute inset-0"
      style={{ display: window.minimized ? "none" : undefined }}
    >
      {frame}
    </div>
  ) : (
    frame
  );
}
/** Renders every open window inside its frame and chrome. */
export function WindowHost({ windows, activeId }: WindowHostProps) {
  const environment = useFrameEnvironment(windows, activeId);
  const { games, commands, winampIndex, winamp, frames, dialogs, modalId } =
    environment;
  return (
    <>
      {frames.map((entry) => renderFrame(environment, entry))}
      <DesktopDialogs
        dialogs={dialogs}
        games={games}
        commands={commands}
        modalId={modalId}
      />
      {/* Disk Defragmenter's run outlives its minimized window: the runner is mounted for as long as the window exists. */}
      {windows.map((window) =>
        window.kind === "defrag" ? (
          <DefragRunner
            key={window.id}
            windowId={window.id}
            drive={window.drive}
            stage={window.stage}
          />
        ) : null,
      )}
      {/* Winamp is Webamp's own windows on a desktop-sized layer that stacks like any other window (10 + index); minimized keeps it playing unseen. */}
      {winamp ? (
        <WinampPlayer
          windowId={winamp.id}
          minimized={winamp.minimized}
          zIndex={10 + winampIndex}
          onFocus={() => {
            if (winamp.id !== activeId) commands.focus(winamp.id);
          }}
        />
      ) : null}
    </>
  );
}
