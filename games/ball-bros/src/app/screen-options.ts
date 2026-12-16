import { type RoomFriends } from "fuse-ui";
import type { HistorySnapshot } from "fuse-ui/results-history";
import { type PlayObserver } from "fuse-ui/play-metrics";
import type { BallRuntime } from "../online/runtime.js";
import type { ArenaRenderer } from "../render/arena.js";
import { type Callbacks } from "fuse-netcode";
import type { RoomView, Settings } from "../online/game.js";
import type { Impact } from "../engine/view.js";
import type { BallView } from "../engine/view.js";
import type { Audio } from "./audio.js";
import { type Store } from "./session.js";
import type { Radio } from "./radio.js";

export type Client = Pick<
  BallRuntime,
  | "start"
  | "stop"
  | "cancel"
  | "input"
  | "command"
  | "frameTiming"
  | "confirmedFrame"
  | "self"
  | "canManage"
> &
  // Optional: a client without it is drawn a tick behind the clock, blended.
  Partial<Pick<BallRuntime, "lead" | "historyReceipts">>;
export interface ScreenOptions {
  /** The Cup owns admission, seats, game selection and rematches. */
  party?: { error(message: string): void };
  base?: string;
  search?: string;
  observePlay?: PlayObserver;
  /** Called with confirmed state only; submission is supplied by the composition root. */
  history?(snapshot: HistorySnapshot): void;
  closeHistory?(read: () => HistorySnapshot, stop: () => void): void;
  online?: {
    code: string;
    display: boolean;
    shared: boolean;
    link: string;
    displayLink: string;
  };
  store: Store;
  settings: Settings;
  qr(link: string): Promise<string>;
  audio: Pick<Audio, "muted" | "unlock" | "play" | "destroy">;
  radio?: Pick<Radio, "enable">;
  attachHeader?(
    header: HTMLElement,
    onOpenChange: (open: boolean) => void,
  ): void;
  /** The results screen's friend buttons, in a room. */
  friends?: {
    publicIdOfMember(memberId: string): string | undefined;
    friendButton(publicId: string): HTMLElement;
  };
  /** The room's own friends controls: INVITE FRIENDS beside the invitation and ADD FRIEND on a seat. */
  roomFriends?: RoomFriends;
  renderer(parent: HTMLElement): ArenaRenderer;
  runtime(callbacks: Callbacks<RoomView, Impact, Settings>): Client;
  now(): number;
  frame(callback: (now: number) => void): number;
  cancelFrame(id: number): void;
  events: EventTarget;
  home(): void;
  retry(): void;
  roomUnavailable(code: string): void;
}

export interface ScreenState {
  renderer?: ArenaRenderer;
  graphicsFailed: boolean;
  retrying: boolean;
  runtime?: Client;
  latest?: BallView;
  playing: boolean;
  shared: boolean;
  activeSettings: Settings;
  stopped: boolean;
}
