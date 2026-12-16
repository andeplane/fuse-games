import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "fuse-ui/social.css";
import "fuse-ui/game-audio.css";
import "./cyberfuse.css";

import { el, createAppPortal, createTopBar } from "fuse-ui";
import type { createGameSocial } from "fuse-ui/social";
import {
  bindAudioInput,
  browserAudioDependencies,
  createAudioControl,
  createGameAudio,
} from "fuse-ui/game-audio";
import { safeStorage } from "fuse-ui/safe-storage";

interface Shell {
  gameId: string;
  base: string;
  social: ReturnType<typeof createGameSocial>;
  home: () => string;
  forceMute: boolean;
}

export function createShell({ gameId, base, social, home, forceMute }: Shell) {
  const audio = createGameAudio(
    browserAudioDependencies(safeStorage(() => localStorage)),
    { forceMute },
  );
  bindAudioInput(audio, document, window);
  const volume = createAudioControl(document, audio, { music: false });

  function header(
    extra: HTMLElement[] = [],
    onOpenChange?: (open: boolean) => void,
  ) {
    const bar = el("header", "", "cyberfuse-top"),
      brand = el("a", "Cyberfuse", "cyberfuse-brand");
    brand.href = home();
    bar.append(
      createAppPortal({
        document,
        current: gameId,
        base,
        search: location.search,
      }).element,
      brand,
      social.element(),
      volume.element,
      ...extra,
    );
    return createTopBar({
      element: bar,
      gameId,
      sound: volume.sound,
      onOpenChange,
    });
  }

  return { audio, header };
}
