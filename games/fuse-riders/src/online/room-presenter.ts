/**
 * What the room page writes for a frame: header, standings, lobby riders, status line and action buttons (#255).
 *
 * This is the part of the room UI's frame callback that is arithmetic over the frame and the device's own state. It
 * holds no DOM and no state; `ui.ts` diffs the result into the page. Wording and rules are unchanged from when the
 * callback computed them inline, and the browser smokes wait on several of these strings.
 */
import { BOT_ID_PREFIX } from "../engine/bot-controller.js";
import type { WorldView } from "../engine/view.js";
import type { AvatarId } from "../engine/avatar-id.js";
import { roundClock } from "../client/arena-announcer.js";
import { scoreLine, notice, riderView } from "./room-hud.js";
import { plainStatus, type StatusTone } from "./status-copy.js";
import type { SpectatorView } from "./fuse-game.js";
import { actions, BETWEEN_ROUNDS } from "./room-actions.js";
export { MAX_RIDERS } from "./room-actions.js";
type RoomPhase = WorldView["phase"];

/** The final-round pause keeps the arena visible until `phaseEndsAtTick`; the match report is ready once it has run out. */
export function recapReady(
  state: Pick<WorldView, "phase" | "tick" | "phaseEndsAtTick">,
): boolean {
  return (
    state.phase === "matchOver" && state.tick >= (state.phaseEndsAtTick ?? 0)
  );
}

export interface RoomPresenterInput {
  state: WorldView;
  /** This device's rider id, `""` before the room confirms it. */
  playerId: string;
  /** Whether this device may run the room right now: the creator, or the delegate holding it while the creator is away. */
  manages: boolean;
  /** Who runs the room, from the frame. Its row wears the HOST badge on every screen, including the host's own. */
  managerId: string;
  /** Another tab took hosting over: this one's host actions are gone. */
  replacedHost: boolean;
  /** This device opened the room. */
  creator: boolean;
  /**
   * The page that opened the room is here — this one, or a member the service still lists. A manager that is not the
   * creator cannot write its own side switch (the fold would drop the second of the pair), so it hands that one job
   * back to the creator's page; with none here there is nobody left who could write it.
   */
  hostPresent: boolean;
  solo: boolean;
  displayOnly: boolean;
  /** From the room screen: the lobby card is up. */
  lobbyCard: boolean;
  /** From the room screen: an invited device without a seat. */
  joining: boolean;
  /** From the room screen: the phone lobby. */
  phoneLobby: boolean;
  /** From the room screen: a phone playing as the thirds controller. */
  mobileActive: boolean;
  /** The fire control is held down right now. */
  bombHeld: boolean;
  /** The room's watching list, from the frame. Watchers hold no seat, so nothing else here reads them. */
  spectators: readonly SpectatorView[];
  readyPlayers?: readonly string[];
}

export interface LobbyRiderView {
  slot: number;
  id: string;
  name: string;
  color: string;
  avatarId: AvatarId;
  status: "READY" | "NOT READY" | "OFFLINE";
  /** This rider runs the room: the row wears the HOST badge. The crown is the round leader's, over in the standings. */
  host: boolean;
}

export interface WatcherView {
  id: string;
  name: string;
  /** `WATCHING` or `OFFLINE`, and on this device's own row what it is here as. */
  status: string;
  /** This watcher runs the room: a host that gave up its seat keeps the badge. */
  host: boolean;
  /** The manager's button for sending this watcher home. */
  remove: RemoveView;
}

/**
 * This device's own button for changing sides without leaving the room. It sits with READY rather than at the end of
 * a roster row: which side this device is on is something it decides about itself, like READY and like its name,
 * head and colour, whereas a small button on a row reads as something done *to* that rider (the row's other button
 * kicks them). One button, not one per row — the room lists this device exactly once, so only one direction of the
 * swap can ever apply.
 *
 * It is the ordinary join and spectate commands sent again by a member the room already lists, so the reasons it is
 * disabled are the runtime's own refusals, said before the tap rather than after it.
 */
export interface SwitchView {
  hidden: boolean;
  disabled: boolean;
  label: "SWAP TO SPECTATOR" | "SWAP TO PLAYER";
  /** Tooltip and accessible name: what the button does, or why it cannot right now. */
  title: string;
}

export interface StandingView {
  id: string;
  /** The rider's name with its state (`· next round`, `· offline`). */
  name: string;
  points: string;
  /** Tooltip and accessible name. */
  title: string;
  color: string;
  avatarId: AvatarId;
  /** Eliminated this round. */
  out: boolean;
  /** 1-based, by match score, this round's points breaking ties. */
  rank: number;
  /** Holds the top match score, once anybody has scored. */
  leader: boolean;
  /** Match score as a fraction of the leader's, for the lead bar. */
  lead: string;
  remove: RemoveView;
}

/** The manager's remove button on a member's row: the same control for an AI rider, a friend and a watcher. */
export interface RemoveView {
  hidden: boolean;
  disabled: boolean;
  title: string;
  label: string;
  /** A human needs asking twice; removing an AI is one tap, as it has always been. */
  confirms: boolean;
}

export interface FireView {
  /** The next shot, in the engine’s Gun → Shell → Five → Triple priority. */
  weapon: "bomb" | "gun" | "shell" | "five" | "triple";
  /** The Gun is armed and a tap fires it. */
  gunReady: boolean;
  title: string;
  /** The fire button's label; undefined without a rider, when the button keeps what it said. */
  label: string | undefined;
}

export interface RoomView {
  joined: boolean;
  recapReady: boolean;
  resultsHidden: boolean;
  avatarHidden: boolean;
  joinPanelHidden: boolean;
  controlsHidden: boolean;
  roundClock: string;
  roundChipHidden: boolean;
  /** The in-arena announcer may show: not behind the lobby card or the join card. */
  announcerVisible: boolean;
  notice: string;
  lobby: {
    count: string;
    empty: boolean;
    riders: LobbyRiderView[];
    watchers: WatcherView[];
    /** Nobody is watching, so the WATCHING block is not there at all. */
    watchersHidden: boolean;
  };
  standings: StandingView[];
  actions: {
    hidden: boolean;
    /** This device's own side of the room, beside READY. */
    switchSide: SwitchView;
    start: { label: "START RACE" | "REMATCH"; disabled: boolean };
    /**
     * Why a rematch cannot start from the results screen, or `undefined` while it can. Set only at `matchOver`, and
     * only when the room is short of riders; the results screen shows it where the ready count would be, and the
     * vote goes with it.
     */
    rematchBlocked: string | undefined;
    ready: { hidden: boolean; pressed: boolean; label: string };
    reset: { disabled: boolean; hidden: boolean };
    shareHidden: boolean;
    addAIDisabled: boolean;
  };
  fire: FireView;
  power: { hidden: boolean; text: string };
  /** This device's rider colour, when it has a rider. */
  playerColor: string | undefined;
  /** The phone HUD shows only on a phone playing as the controller. */
  hudHidden: boolean;
  /** The phone HUD's text, whenever this device has a rider. */
  hud: { fire: string; wins: string; clock: string } | undefined;
}

function roomStatus(input: RoomPresenterInput) {
  const { state, playerId } = input;
  // A tab another one replaced as host cannot act on the room any more, whatever the fold still says it manages.
  const manages = input.manages && !input.replacedHost;
  const player = state.players.find((p) => p.id === playerId);
  const joined = Boolean(player);
  const watching = input.spectators.some((seat) => seat.id === playerId);
  const ready = recapReady(state);
  const clock = roundClock(state);
  const connected = state.players.filter((p) => p.connected).length;
  const watchingCount = input.spectators.filter(
    (seat) => seat.connected,
  ).length;
  return {
    manages,
    player,
    joined,
    watching,
    ready,
    clock,
    connected,
    watchingCount,
  };
}
export type RoomStatus = ReturnType<typeof roomStatus>;

const BEFORE_PLAY: readonly RoomPhase[] = ["lobby", "countdown"];

function standings(input: RoomPresenterInput): StandingView[] {
  const { state, manages } = input;
  // Cards are ordered by match score (this round's points break ties); the leader is marked once somebody has scored.
  const ranked = [...state.players].sort(
    (a, b) =>
      b.matchScoreUnits - a.matchScoreUnits ||
      b.roundScoreUnits - a.roundScoreUnits,
  );
  const topScore = ranked[0]?.matchScoreUnits ?? 0;
  const removable = BETWEEN_ROUNDS.includes(state.phase);
  return state.players.map((p) => {
    const points = scoreLine(p);
    return {
      id: p.id,
      slot: p.slot,
      name: `${p.name}${p.waitingForNextRound ? " · next round" : p.connected ? "" : " · offline"}`,
      points,
      title: `${p.name} · ${points} this round`,
      color: p.color,
      avatarId: p.avatarId,
      out: !p.alive && !BEFORE_PLAY.includes(state.phase),
      rank: ranked.indexOf(p) + 1,
      leader: topScore > 0 && p.matchScoreUnits === topScore,
      lead: topScore > 0 ? String(p.matchScoreUnits / topScore) : "0",
      // The manager may remove an AI rider or a friend, never itself. Both wait for a pause: outside one a removed
      // rider is only marked absent, and the manager's own presence duties would log it back a moment later.
      remove: removeView({
        hidden: !manages || p.id === input.playerId,
        removable,
        bot: p.id.startsWith(BOT_ID_PREFIX),
        name: p.name,
      }),
    };
  });
}

function removeView(input: {
  hidden: boolean;
  removable: boolean;
  bot: boolean;
  name: string;
}): RemoveView {
  return {
    hidden: input.hidden,
    disabled: !input.removable,
    title: input.removable
      ? input.bot
        ? "Remove AI rider"
        : `Remove ${input.name} from the room`
      : input.bot
        ? "Remove AI between rounds or return to menu"
        : "Remove riders between rounds or return to menu",
    label: input.bot
      ? `Remove ${input.name}`
      : `Remove ${input.name} from the room`,
    confirms: !input.bot,
  };
}

function lobbyRider(
  p: WorldView["players"][number],
  input: RoomPresenterInput,
): LobbyRiderView {
  const { solo, managerId } = input;
  return {
    id: p.id,
    slot: p.slot,
    name: p.name,
    color: p.color,
    avatarId: p.avatarId,
    status: !p.connected
      ? "OFFLINE"
      : solo ||
          p.id.startsWith(BOT_ID_PREFIX) ||
          input.readyPlayers?.includes(p.id)
        ? "READY"
        : "NOT READY",
    // A solo run has nobody to tell who runs the room.
    host: !solo && p.id === managerId,
  };
}

function lobbyView(
  input: RoomPresenterInput,
  { connected, watchingCount, manages }: RoomStatus,
): RoomView["lobby"] {
  const { state, playerId, managerId } = input;
  return {
    // The watchers go beside the riders, before the call for more: "1 rider · 1 watching · Waiting for at least 2 riders".
    count: [
      ...(connected >= 2
        ? [`${connected} riders`]
        : connected === 1
          ? ["1 rider"]
          : []),
      ...(watchingCount ? [`${watchingCount} watching`] : []),
      ...(connected < 2 ? ["Waiting for at least 2 riders"] : []),
    ].join(" · "),
    empty: state.players.length === 0,
    riders: state.players.map((p) => lobbyRider(p, input)),
    watchers: input.spectators.map((seat) => ({
      id: seat.id,
      name: seat.name,
      // The badge says who runs the room; the status still says whose row this is and whether it is still here.
      status: `${seat.id === playerId ? "YOU · " : ""}${seat.connected ? "WATCHING" : "OFFLINE"}`,
      host: seat.id === managerId,
      // A watcher holds no seat and no simulation state, so it can be sent home in any phase.
      remove: removeView({
        hidden: !manages || seat.id === playerId,
        removable: true,
        bot: false,
        name: seat.name,
      }),
    })),
    watchersHidden: input.spectators.length === 0,
  };
}

/** The room page's frame, as data. */
export function presentRoom(input: RoomPresenterInput): RoomView {
  const status = roomStatus(input);
  const { joined, watching, ready, clock, manages } = status;
  const { state, solo, displayOnly } = input;
  return {
    joined,
    recapReady: ready,
    resultsHidden: !ready,
    // A lobby choice, and one this rider has not finished making: the name, head and colour buttons leave with the
    // lobby, and they leave the moment this rider says READY. READY is what settles an identity for the round —
    // after it the room is only waiting on everyone else, and a rider still recolouring is a rider not yet ready.
    // Un-readying brings all three back, so this is a gate rather than a one-way door.
    //
    // A tab another one replaced as host is done whatever its seat says: it lost READY with the rest of the action
    // bar long before this, and settling an identity it can no longer ready up is nothing. Said here rather than
    // left to the bar's own `hidden`, so that the open picker is closed too — the page closes them on this flag, and
    // a group hidden only by an ancestor would leave a dialog up over a dead tab with a live button in it.
    avatarHidden:
      !joined ||
      state.phase !== "lobby" ||
      input.replacedHost ||
      (input.readyPlayers?.includes(input.playerId) ?? false),
    joinPanelHidden: joined || watching || displayOnly,
    controlsHidden: !joined || displayOnly,
    roundClock: clock,
    roundChipHidden: !clock || input.lobbyCard,
    announcerVisible: !input.lobbyCard && !input.joining,
    notice:
      !solo && joined && state.phase === "lobby"
        ? "Ready up — the race starts when everyone is ready"
        : notice(input, status),
    lobby: lobbyView(input, status),
    standings: standings({ ...input, manages }),
    actions: actions(input, status),
    ...riderView(input, status),
  };
}

export interface StatusView {
  /** What the header shows. */
  text: string;
  /** The runtime's full wording, for the tooltip and diagnostics. */
  raw: string;
  tone: StatusTone;
  /** The button beside the status: RETRY, TAKE OVER HOSTING, or none. */
  action: "RETRY" | "TAKE OVER HOSTING" | undefined;
  /** Another tab took hosting over. */
  replaced: boolean;
}

/** The header's link status. Players read three states; the runtime's wording stays in the tooltip. */
export function presentStatus(raw: string): StatusView {
  const plain = plainStatus(raw);
  // A replaced host tab cannot act on the room any more: one button reclaims hosting (a reload re-authenticates).
  const replaced = /replaced/i.test(raw);
  return {
    text: plain.text,
    raw,
    tone: plain.tone,
    action: replaced ? "TAKE OVER HOSTING" : plain.retry ? "RETRY" : undefined,
    replaced,
  };
}
