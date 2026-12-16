import type { TestContext } from "node:test";
import { Window } from "happy-dom";

/** Restore even a pre-existing browser shim when the test finishes. */
export function installGlobals(
  t: TestContext,
  bindings: Record<string, unknown>,
) {
  for (const [key, value] of Object.entries(bindings)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
}

export function riderDom(t: TestContext, width = 1280) {
  const browser = new Window({ width });
  t.after(async () => {
    await browser.happyDOM.close();
  });
  installGlobals(t, { window: browser, document: browser.document });
}
