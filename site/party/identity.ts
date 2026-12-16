import { safeStorage } from "fuse-ui/safe-storage";
import type { PartySnapshot } from "fuse-network-protocol";

export function partyIdentity(display: boolean) {
  const storage = safeStorage(() => localStorage);
  const session = safeStorage(() => sessionStorage);
  const key = (code: string) =>
    "fuse.party." + (display ? "display." : "player.") + code;
  function previous(code: string) {
    const token = session.getItem(key(code)) ?? storage.getItem(key(code));
    return token && /^[0-9a-f]{64}$/.test(token) ? token : undefined;
  }

  function prepare(code: string) {
    const token =
      previous(code) ??
      Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
    // A lost reply can leave a seat already occupied. Retry with the same identity.
    if (code) session.setItem(key(code), token);
    return token;
  }

  function remember(s: PartySnapshot, token: string) {
    const joined = s.code;
    storage.setItem(key(joined), token);
    // A browser can allow sessionStorage while blocking persistent writes.
    session.setItem(key(joined), token);
    if (!display)
      storage.setItem(
        "fuse.party.name",
        s.players.find((p) => p.id === s.selfId)!.name,
      );
  }

  function forget(joined: string) {
    storage.removeItem(key(joined));
    session.removeItem(key(joined));
  }

  return {
    previous,
    prepare,
    remember,
    forget,
    playerName: () => storage.getItem("fuse.party.name") ?? "",
  };
}
