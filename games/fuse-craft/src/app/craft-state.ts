import { type LoadState } from "./setup-screen.js";
import type { MapDefinition, Outcome } from "../engine/types.js";
import { type AiStrategy } from "../engine/types.js";
import { type PlayScreen } from "fuse-ui";
import { type PresentationAudio } from "./audio.js";
import { type BattlefieldDependencies } from "./battlefield.js";
import { type GuideSection } from "./guide.js";
import { type BuildKind } from "../engine/catalog.js";
import { type CommandPanel } from "./command-card.js";
import type {
  GameMode,
  MapRepository,
  MapSummary,
  NeuralSession,
  PreferencesStore,
  PresentationPreferences,
  SessionFactory,
  OnlineDependencies,
  OnlineSession,
  OpeningChoice,
} from "./contracts.js";

export type Screen =
  "menu" | "setup" | "game" | "multiplayer" | "room" | "guide";

export interface AppDependencies extends BattlefieldDependencies {
  maps: MapRepository;
  preferences: PreferencesStore;
  createSession: SessionFactory;
  /** Full-screen play, where the browser supports it. */
  fullscreen?: {
    active(): boolean;
    toggle(): void;
    onChange(callback: () => void): () => void;
  };
  /** The Fuse app portal, placed first in every page header. */
  portal?: () => HTMLElement;
  /** Shared account and friends controls. */
  social?: () => HTMLElement;
  /** Friend controls for the results screen: a room member's account and its button. */
  friends?: {
    publicIdOfMember(memberId: string): string | undefined;
    friendButton(publicId: string): HTMLElement;
    /** Opens the friends panel, where a friend is invited into the room. */
    open?(): void;
  };
  /** Draws random openings; Math.random unless a test injects one. */
  random?: () => number;
  /** Online Versus rooms; omitted where the page cannot reach the room service. */
  online?: OnlineDependencies;
  /** A room code from the page address, opened on load. */
  initialRoom?: string;
  audio?: PresentationAudio;
  forcedMute?: boolean;
  /** Input surface used for control guidance; supplied by the browser adapter. */
  touch?: boolean;
}
export class CraftState {
  screen: Screen = "menu";
  mode: GameMode = "skirmish";
  catalog: LoadState<MapSummary[]> | null = null;
  selectedId: string | null = null;
  mapState: LoadState<MapDefinition> | null = null;
  selectedSlot = 0;
  selectedCell: number | null = null;
  placement: BuildKind | null = null;
  placementCell: number | null = null;
  placementMessage = "";
  pending: "reset" | "leave" | null = null;
  online: OnlineSession | null = null;
  roomCode = "";
  roomError: string | null = null;
  creatingRoom = false;
  playerName: string;
  /** This room has already seated its viewer once on arriving (or found no name to seat). */
  autoSeated = false;
  roomJoinSlot: number | undefined;
  roomBackground: { root: HTMLElement; stop(): void } | undefined;
  roomQr: { code: string; url: string } | null = null;
  launchError: string | null = null;
  launching = false;
  session: NeuralSession | null = null;
  unsubscribe: (() => void) | null = null;
  aborter: AbortController | null = null;
  generation = 0;
  disposed = false;
  preferences: PresentationPreferences;
  instantConstruction = false;
  instantResearch = false;
  // The opening chosen in setup, and the one drawn for the current match.
  aiStrategy: OpeningChoice = "random";
  opponentOpening: AiStrategy = "balanced";
  powerups = true;
  firstAiStrategy: OpeningChoice = "random";
  firstOpening: AiStrategy = "pressure";
  notices: Outcome[] = [];
  // How to Play: the open section, and whether it is open over a match.
  guideSection: GuideSection = "goal";
  helpOpen = false;
  portal: HTMLElement | undefined;
  // The guided first game: the coach's current step, or null.
  tutorial: { step: number } | null = null;
  // Why the tutorial's map could not be loaded, shown on the setup screen.
  tutorialError: string | null = null;
  // The control focused before How to play opened over a match.
  helpReturn: HTMLElement | null = null;
  noticeTick = -1;
  noticeMatch = "";
  panel: CommandPanel = "inspect";
  commandPage = 0;
  // A press on the minimap keeps the camera on the pointer until release.
  minimapDrag: number | null = null;

  playScreen: PlayScreen | undefined;
  playStage: HTMLElement | undefined;
  constructor(dependencies: AppDependencies) {
    this.playerName = dependencies.online?.savedName() ?? "";
    this.preferences = dependencies.preferences.read();
    dependencies.audio?.configure(this.preferences);
  }
}
