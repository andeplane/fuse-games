/** Read the browser's own clipping result, including fixed-position descendants
 * that escape an ancestor's overflow. The function is serialized by Playwright,
 * so all DOM access lives here and it has no imports or captured constants. */
export async function observePlay(
  node: Element,
  {
    boardSelector,
    groups,
    timeoutMs,
  }: { boardSelector?: string; groups: readonly string[]; timeoutMs: number },
) {
  const board = boardSelector ? document.querySelector(boardSelector) : null;
  const visibility = { opacityProperty: true, visibilityProperty: true };
  const targets = [...document.querySelectorAll(groups.join(", "))].filter(
    (target) => target.checkVisibility(visibility),
  );
  const elements = new Set([node, ...targets]);
  if (board) elements.add(board);
  const entries = await new Promise<Map<Element, IntersectionObserverEntry>>(
    (resolve, reject) => {
      const observed = new Map<Element, IntersectionObserverEntry>();
      const observer = new IntersectionObserver((batch) => {
        for (const entry of batch) observed.set(entry.target, entry);
        if (observed.size < elements.size) return;
        clearTimeout(timeout);
        observer.disconnect();
        resolve(observed);
      });
      const timeout = setTimeout(() => {
        observer.disconnect();
        reject(
          new Error(
            `Timed out observing playfield geometry (received ${observed.size} of ${elements.size} targets)`,
          ),
        );
      }, timeoutMs);
      for (const element of elements) observer.observe(element);
    },
  );
  const root = document.scrollingElement;
  return {
    viewport: { width: innerWidth, height: innerHeight },
    scroll: {
      x: scrollX,
      y: scrollY,
      width: root?.scrollWidth ?? 0,
      height: root?.scrollHeight ?? 0,
    },
    elements: [...entries.values()].map(
      ({
        target,
        boundingClientRect: bounds,
        intersectionRect,
        isIntersecting,
      }) => ({
        field: target === node,
        board: target === board,
        visible: target.checkVisibility(visibility),
        isIntersecting,
        bounds: {
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
        },
        intersection: {
          width: intersectionRect.width,
          height: intersectionRect.height,
        },
        label:
          target === node || target === board
            ? ""
            : (target.getAttribute("aria-label") ??
              target.textContent?.trim() ??
              target.tagName),
        groups: groups.filter((selector) => target.matches(selector)),
      }),
    ),
  };
}

export type PlayGeometry = Awaited<ReturnType<typeof observePlay>>;
type Entry = PlayGeometry["elements"][number];
type Size = PlayGeometry["viewport"];
export interface Expectations {
  viewport: Size;
  groups: readonly string[];
  boardSelector?: string;
  phone: boolean;
}

const TOLERANCE = 1;
const MIN_TOUCH_SIZE = 44;
const LABEL_LENGTH = 48;
const PRECISION = 3;

function fullyExposed({ bounds, intersection }: Entry) {
  return (
    intersection.width >= bounds.width - TOLERANCE &&
    intersection.height >= bounds.height - TOLERANCE
  );
}

function fieldFits(field: Entry, viewport: Size) {
  const { x, y, width, height } = field.bounds;
  // Check signed edges. A field extending outside the screen fails too.
  return (
    field.visible &&
    fullyExposed(field) &&
    Math.abs(x) <= TOLERANCE &&
    Math.abs(y) <= TOLERANCE &&
    Math.abs(x + width - viewport.width) <= TOLERANCE &&
    Math.abs(y + height - viewport.height) <= TOLERANCE
  );
}

function clipped(entry: Entry, viewport: Size) {
  const { x, y, width, height } = entry.bounds;
  return (
    x < -TOLERANCE ||
    y < -TOLERANCE ||
    x + width > viewport.width + TOLERANCE ||
    y + height > viewport.height + TOLERANCE ||
    !fullyExposed(entry)
  );
}

function smallTarget({ bounds: { width, height }, label }: Entry) {
  return `${label.slice(0, LABEL_LENGTH)} (${Math.floor(width)}×${Math.floor(height)})`;
}

function measureControls(
  { viewport, elements }: PlayGeometry,
  expected: Expectations,
) {
  const controls = elements.filter(
    (entry) =>
      !entry.field &&
      !entry.board &&
      entry.bounds.width !== 0 &&
      entry.bounds.height !== 0,
  );
  const matched = new Set(controls.flatMap((entry) => entry.groups));
  const smallTouchTargets = expected.phone
    ? controls
        .filter(
          ({ bounds }) =>
            bounds.width < MIN_TOUCH_SIZE || bounds.height < MIN_TOUCH_SIZE,
        )
        .map(smallTarget)
    : [];
  return {
    controlsObserved: controls.length,
    missingControls: expected.groups.filter((group) => !matched.has(group)),
    clippedControls: controls
      .filter((control) => clipped(control, viewport))
      .map((control) => control.label),
    ...(smallTouchTargets.length ? { smallTouchTargets } : {}),
  };
}

function measureField(field: Entry, viewport: Size) {
  const { width, height } = field.intersection;
  const area = width * height;
  const aspect = field.bounds.width / field.bounds.height;
  const ideal = Math.min(
    viewport.width ** 2 / aspect,
    viewport.height ** 2 * aspect,
  );
  return {
    cover: +(area / (viewport.width * viewport.height)).toFixed(PRECISION),
    fit: +Math.min(1, area / ideal).toFixed(PRECISION),
    fieldFits: fieldFits(field, viewport),
  };
}

function scrolls({ scroll, viewport }: PlayGeometry) {
  return (
    !!scroll.x ||
    !!scroll.y ||
    scroll.width > viewport.width + TOLERANCE ||
    scroll.height > viewport.height + TOLERANCE
  );
}

export function measurePlay(geometry: PlayGeometry, expected: Expectations) {
  const { elements, viewport } = geometry;
  const field = elements.find((entry) => entry.field);
  if (!field) throw new Error("Missing playfield geometry");
  const board = elements.find((entry) => entry.board);
  return {
    field: field.bounds,
    board: board?.bounds,
    boardFits:
      !expected.boardSelector ||
      (!!board && board.visible && board.isIntersecting && fullyExposed(board)),
    ...measureField(field, viewport),
    scrolls: scrolls(geometry),
    ...measureControls(geometry, expected),
    expectedViewport:
      viewport.width === expected.viewport.width &&
      viewport.height === expected.viewport.height,
  };
}
