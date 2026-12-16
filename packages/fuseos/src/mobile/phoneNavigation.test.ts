import {
  browserPhoneNavigation,
  browserWelcomePreference,
} from "./phoneNavigation";

describe("Phone browser navigation", () => {
  const original = window.location.href;
  const initial = window.history.state;
  afterEach(() => {
    window.history.replaceState(initial, "", original);
  });

  it("takes the first launch target, backs out of an external link and detaches listeners", () => {
    window.history.replaceState(null, "", "?open=fuseball,paint&mute#mark");
    const route = browserPhoneNavigation(window);
    const changed = vi.fn();
    const stop = route.subscribe(changed);
    expect(route.read()).toBe("fuseball");
    route.back();
    expect(route.read()).toBe("home");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe("#mark");
    expect(new URL(window.location.href).searchParams.has("mute")).toBe(true);
    stop();
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("adds one history entry per distinct screen and removes open when returning home", () => {
    window.history.replaceState(null, "", "?record&mute");
    const route = browserPhoneNavigation(window);
    route.push("about");
    expect(route.read()).toBe("about");
    expect(window.history.state).toEqual({ phone: true });
    const entries = window.history.length;
    route.push("about");
    expect(window.history.length).toBe(entries);
    route.push("home");
    const params = new URL(window.location.href).searchParams;
    expect(params.has("open")).toBe(false);
    expect(params.has("record")).toBe(true);
    expect(params.has("mute")).toBe(true);
  });

  it("remembers welcome dismissal on a later boot", () => {
    const key = "fuse.phone.welcome.v1";
    const previous = localStorage.getItem(key);
    try {
      localStorage.removeItem(key);
      const welcome = browserWelcomePreference(window);
      expect(welcome.seen()).toBe(false);
      welcome.dismiss();
      expect(browserWelcomePreference(window).seen()).toBe(true);
    } finally {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    }
  });
});
