import type { ReactNode } from "react";
import { FriendsDepsContext } from "./friends/friendsDepsContext";
import { PresenceServiceContext } from "./friends/presenceService";
import { SoundServiceContext } from "./sounds/soundContext";
import { WinampDepsContext } from "./winamp/winampDepsContext";
import { browserMedia } from "./browserMedia";
import { browserFriends } from "./friends/browserFriends";
/** Media and presence are shared across desktop mounts and created in boot order. */
export function createBrowserPrograms(muted: boolean) {
  const { winampDeps, sounds } = browserMedia(muted);
  const { presence, friendsDeps } = browserFriends(muted);
  return function BrowserPrograms({ children }: { children: ReactNode }) {
    return (
      <WinampDepsContext.Provider value={winampDeps}>
        <SoundServiceContext.Provider value={sounds}>
          <PresenceServiceContext.Provider value={presence}>
            <FriendsDepsContext.Provider value={friendsDeps}>
              {children}
            </FriendsDepsContext.Provider>
          </PresenceServiceContext.Provider>
        </SoundServiceContext.Provider>
      </WinampDepsContext.Provider>
    );
  };
}
