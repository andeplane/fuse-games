import { createUhOhSound } from "./alertSound";
import { createDemoPresenceService } from "./demoPresenceService";
import type { FriendsDeps } from "./friendsDepsContext";
import { defaultFriendsDeps } from "./friendsDepsContext";
import { apiUrlFor, createRealPresenceService } from "./realPresenceService";
import { createSwitchablePresenceService } from "./switchablePresenceService";
export function browserFriends(muted: boolean) {
  // Fuse Messenger: the live friend list over the room service's friends routes, with the scripted demo behind
  // File > Demo buddies. Sign-in and the SDK behind it load on the first click that needs them, never at boot.
  const presence = createSwitchablePresenceService(
    createRealPresenceService({
      fetch: window.fetch.bind(window),
      apiUrl: apiUrlFor(
        import.meta.env.VITE_API_ORIGIN,
        window.location.origin,
      ),
    }),
    () => createDemoPresenceService({ schedule: defaultFriendsDeps.schedule }),
  );
  const friendsDeps: FriendsDeps = {
    ...defaultFriendsDeps,
    playAlert: muted ? () => undefined : createUhOhSound(),
  };
  return { presence, friendsDeps };
}
