// One top-level microphone owner keeps a playtest alive across FuseOS windows.
// An unavailable playtest tool must never prevent the desktop from mounting.
void Promise.all([import("fuse-ui/playtest"), import("fuse-ui/playtest.css")])
  .then(([{ installBrowserPlaytest }]) =>
    installBrowserPlaytest({
      document,
      window,
      gameId: "fuseos",
      recordingOnly: true,
    }),
  )
  .catch(() => undefined);

if (
  matchMedia("(max-width: 899px), (pointer: coarse) and (hover: none)").matches
)
  await import("../packages/fuseos/src/mobile/main.tsx");
else await import("../packages/fuseos/src/main.tsx");

export {};
