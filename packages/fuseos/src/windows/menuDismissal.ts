import { matchShortcut } from "../lib/shortcuts";
/** Stop listening when a menu closes, before its window is removed. */
export function watchMenuDismissal(
  menuRef: { current: HTMLElement | null },
  onClose: () => void,
) {
  const onMouseDown = (event: MouseEvent) => {
    if (
      event.target instanceof Node &&
      !menuRef.current?.contains(event.target)
    )
      onClose();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (matchShortcut(event, "desktop.closeMenu")) onClose();
  };
  document.addEventListener("mousedown", onMouseDown);
  document.addEventListener("keydown", onKeyDown);
  return () => {
    document.removeEventListener("mousedown", onMouseDown);
    document.removeEventListener("keydown", onKeyDown);
  };
}
