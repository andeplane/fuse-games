import { renderHook } from "@testing-library/react";
import { useContext } from "react";
import { createBrowserPrograms } from "./BrowserPrograms";
import { browserStartup } from "./browserStartup";
import { FriendsDepsContext } from "./friends/friendsDepsContext";
import { PresenceServiceContext } from "./friends/presenceService";
import { SoundServiceContext } from "./sounds/soundContext";
import { WinampDepsContext } from "./winamp/winampDepsContext";

describe("Desktop boot", () => {
  it("consumes deep links and demo options only on the first boot", () => {
    const original = window.location.href;
    const state = window.history.state;
    try {
      window.history.replaceState(
        { from: "link" },
        "",
        "?open=paint,about&mute&fold=stage:4#anchor",
      );
      const boot = browserStartup();
      expect(boot.initialOpen).toEqual([{ kind: "paint" }, { kind: "about" }]);
      expect(boot.muted).toBe(true);
      expect(boot.system32Deps.demo).toEqual({ kind: "stage", stage: 4 });
      expect(window.history.state).toEqual({ from: "link" });
      expect(window.location.hash).toBe("#anchor");
      const next = browserStartup();
      expect(next.initialOpen).toEqual([]);
      expect(next.system32Deps.demo).toBeUndefined();
      expect(next.muted).toBe(true);
    } finally {
      window.history.replaceState(state, "", original);
    }
  });
  it("provides one muted desktop session across remounts and switches to demo buddies", () => {
    const wrapper = createBrowserPrograms(true);
    const usePrograms = () => ({
      sounds: useContext(SoundServiceContext),
      presence: useContext(PresenceServiceContext),
      friends: useContext(FriendsDepsContext),
      player: useContext(WinampDepsContext),
    });
    const first = renderHook(usePrograms, { wrapper });
    const session = first.result.current;
    first.unmount();
    const second = renderHook(usePrograms, { wrapper });
    try {
      expect(second.result.current.presence).toBe(session.presence);
      expect(second.result.current.sounds).toBe(session.sounds);
      expect(session.sounds.muted).toBe(true);
      expect(session.sounds.play("ding").audible).toBe(false);
      expect(session.friends.playAlert()).toBeUndefined();
      expect(session.player.createPlayer).toBeTypeOf("function");
      expect(session.presence.snapshot().mode).toBe("live");
      session.presence.setMode("demo");
      expect(second.result.current.presence.snapshot().mode).toBe("demo");
    } finally {
      second.unmount();
      session.presence.dispose();
      session.sounds.stopAll();
      window.dispatchEvent(new KeyboardEvent("keydown"));
    }
  });
});
