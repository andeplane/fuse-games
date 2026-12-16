import type { RoomView, Settings } from "../online/game.js";

type Player = RoomView["players"][number];
interface Audience {
  seated: Player | undefined;
  display: boolean;
  manage: boolean;
}
function viewerName({ display, seated }: Audience) {
  if (display) return "TV DISPLAY";
  return seated
    ? `P${seated.slot + 1} ${seated.name.toUpperCase()}`
    : "WAITING FOR NEXT MATCH";
}
function roomNote(v: RoomView, { seated, display, manage }: Audience) {
  if (v.stage !== "lobby")
    return !seated && !display
      ? "Match in progress. You can join when the room returns to the lobby."
      : "";
  if (v.players.length < 2)
    return "Invite a friend or add a bot. Two players start a match.";
  return manage
    ? "Everyone here? Start when your group is ready."
    : "Waiting for the room manager to start.";
}
function canPlay(view: RoomView, { display, seated }: Audience, me: string) {
  const base = view.arena?.bases.find((b) => b.id === me);
  return (
    !display && !!seated?.connected && !!base?.alive && view.stage === "running"
  );
}
function playerList(
  v: RoomView,
  { me, managerId, manage }: { me: string; managerId: string; manage: boolean },
) {
  const lobby = v.stage === "lobby";
  return v.players.map((p) => ({
    id: p.id,
    slot: p.slot,
    name: `${p.name}${p.id === me ? " (you)" : ""}`,
    color: p.slot,
    status: p.bot ? "BOT" : p.connected ? "HERE" : "AWAY",
    host: p.id === managerId,
    removable: manage && lobby && p.bot,
  }));
}
export function roomModel(
  v: RoomView,
  me: string,
  manager: boolean,
  display: boolean,
  shared: boolean,
  settings: Settings,
  /** Who runs the room in this frame: their seat carries HOST. */
  managerId = "",
) {
  const seated = v.players.find((p) => p.id === me);
  const lobby = v.stage === "lobby",
    over = v.stage === "over";
  const manage = manager && !display;
  const audience = { seated, display, manage };
  return {
    lobby,
    over,
    askName: lobby && !display && !seated,
    controller: shared && !display && !lobby,
    controls: canPlay(v, audience, me),
    canStart:
      manage && v.players.filter((p) => p.connected || p.bot).length >= 2,
    canAdd: manage && lobby && v.players.length < 5,
    manage,
    mapId: settings.mapId,
    display: settings.display,
    name: viewerName(audience),
    slot: seated?.slot,
    // This device's own seat while the room waits: what a move to another open seat is asked with.
    own: lobby && seated ? { name: seated.name, slot: seated.slot } : undefined,
    note: roomNote(v, audience),
    players: playerList(v, { me, managerId, manage }),
  };
}
