import type { PartyCommand, PartySnapshot } from "fuse-network-protocol";
import { button, el } from "fuse-ui";
import { createPartyLobby } from "./lobby.js";
import { createPartyRound } from "./live.js";
import { createPartyResults } from "./results.js";

type StageOptions = {
  main: HTMLElement;
  send(command: PartyCommand): void;
  base: string;
  muted: boolean;
};

export function mountStage(
  s: PartySnapshot,
  { main, send, base, muted }: StageOptions,
) {
  if (s.phase === "lobby") return createPartyLobby(main, send);
  if (s.phase !== "playing") return createPartyResults(main, send);
  if (s.assignment) return createPartyRound(main, s, send, base, muted);
  const idle = el(
    "div",
    "This Cup is playing on individual screens.",
    "party-tv-idle",
  );
  const leave = button("Leave");
  leave.onclick = () => send({ type: "leave" });
  idle.append(leave);
  main.replaceChildren(idle);
  return {
    update() {},
    destroy() {
      idle.remove();
    },
  };
}
