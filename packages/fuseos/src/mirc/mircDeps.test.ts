import { browserMircDeps } from "./mircDeps";
import { MIRC_PREFS_KEY } from "./mircPrefs";

describe("mIRC browser dependencies", () => {
  it("restores the saved nick and fills in missing preferences from browser defaults", () => {
    const previous = localStorage.getItem(MIRC_PREFS_KEY);
    try {
      localStorage.setItem(MIRC_PREFS_KEY, JSON.stringify({ nick: "Hazel" }));
      const deps = browserMircDeps();
      const prefs = deps.prefs.get();
      expect(prefs?.nick).toBe("Hazel");
      expect(prefs?.firstRun).toBeGreaterThan(0);
      expect(prefs?.firstRun).toBeLessThanOrEqual(deps.now());
      const sample = deps.random();
      expect(sample).toBeGreaterThanOrEqual(0);
      expect(sample).toBeLessThan(1);
    } finally {
      if (previous === null) localStorage.removeItem(MIRC_PREFS_KEY);
      else localStorage.setItem(MIRC_PREFS_KEY, previous);
    }
  });
  it("uses cancellable browser timers", async () => {
    const { scheduler } = browserMircDeps();
    const cancelled = vi.fn();
    const handle = scheduler.setTimeout(cancelled, 0);
    scheduler.clearTimeout(handle);
    await new Promise<void>((done) => scheduler.setTimeout(done, 0));
    expect(cancelled).not.toHaveBeenCalled();
  });
});
