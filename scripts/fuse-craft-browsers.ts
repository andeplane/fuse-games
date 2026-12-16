import {
  chromium,
  webkit,
  type Browser,
  type BrowserType,
  type LaunchOptions,
} from "playwright";

type Exercise = (browser: Browser, name: string) => Promise<void>;

/** Each probe owns its engine until it finishes or an assertion fails. */
export async function runCraftBrowser(
  engine: BrowserType,
  exercise: (browser: Browser) => Promise<void>,
  options?: LaunchOptions,
): Promise<void> {
  const browser = await engine.launch(options);
  try {
    await exercise(browser);
  } finally {
    await browser.close();
  }
}

export async function checkCraftBrowsers(exercise: Exercise): Promise<void> {
  for (const [name, engine] of Object.entries({ chromium, webkit }))
    await runCraftBrowser(engine, (browser) => exercise(browser, name));
}
