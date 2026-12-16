import type { ChatKind, HubConnection, DcClientDeps } from "./dcClient";
import { formatBytes } from "./format";
import { FUSEHUB } from "./hubs";
import { pick, randomInt } from "./rng";
const CHATTER = [
  "anyone got a free slot?? :(",
  "whats the min share here",
  "lol",
  "brb pizza",
  "can someone upload CD2 pls, stuck at 99%",
  "who is downloading from me at 0.4 kB/s??",
  "DC++ 0.401 is out, upgrade your clients ppl",
  "where do i get the hublist",
  "a/s/l?",
  "anyone seen the new Winamp skin?",
  "my ISP capped me at 5 GB/month, this is torture",
  "is it legal if i delete it after 24 hours",
  "why is everyone passive",
  "finally got my 512k ADSL!!!",
  "I have a 56k modem, be gentle",
  "hash checking... hash checking... hash checking...",
  "ops are sleeping, party time",
  "BRB, mom needs the phone line",
  "anybody playing UT2003 tonight?",
  "who wants to trade slots",
] as const;

const FUSEHUB_CHATTER = [
  "FuseBot shares the whole soundtrack, search 'fuse'",
  "Fuseball 5v5 tonight, who's in?",
  "I share my C:\\ and nobody has noticed yet",
  "Fuse Riders > Fuse Choppers, fight me",
  "search README, everyone has it lol",
] as const;

export const KICK_DELAY_MS = 30_000;
export const FAKE_SHARE_DELAY_MS = 8_000;
export function hubKey(address: string) {
  return `hub:${address}`;
}
interface HubHost {
  nick(): string;
  fileCount(): number;
  shared(): number;
  connection(address: string): HubConnection | undefined;
  updateHub(
    address: string,
    patch: (entry: HubConnection) => HubConnection,
  ): void;
  line(address: string, kind: ChatKind, text: string, nick?: string): void;
  disconnected(address: string): void;
  schedule(owner: string, ms: number, run: () => void): void;
  cancel(owner: string): void;
}
/** A connected hub's background chat, moderation and bot replies share its timer owners. */
export class HubActivity {
  constructor(
    private readonly deps: DcClientDeps,
    private readonly host: HubHost,
  ) {}
  reply(connection: HubConnection, message: string) {
    const { address } = connection;
    const reply = (content: () => string) =>
      this.host.schedule(hubKey(address), 400, () =>
        this.host.line(address, "chat", content(), connection.hub.bot),
      );
    if (message.startsWith("+help"))
      reply(
        () =>
          "Commands: +help, +rules, +myinfo. That is all, this bot is from 2002.",
      );
    else if (message.startsWith("+rules"))
      reply(
        () =>
          `Min share ${formatBytes(connection.hub.minShare)}. No fakers. Be nice.`,
      );
    else if (message.startsWith("+myinfo"))
      reply(
        () =>
          `${this.host.nick()}: share ${formatBytes(this.host.shared())}, tag <++ V:0.401,M:A,H:1/0/0,S:3>`,
      );
  }
  chatter(address: string): void {
    this.host.schedule(
      hubKey(address),
      randomInt(this.deps.random, 4_000, 12_000),
      () => {
        const connection = this.host.connection(address);
        if (!connection || connection.status !== "connected") return;
        const talkers = connection.users.filter(
          (user) => !user.op && user.nick !== this.host.nick(),
        );
        const [first, ...rest] = talkers;
        if (first) {
          const lines =
            connection.address === FUSEHUB
              ? [...CHATTER, ...FUSEHUB_CHATTER]
              : [...CHATTER];
          const text = lines[Math.floor(this.deps.random() * lines.length)];
          if (text)
            this.host.line(
              address,
              "chat",
              text,
              pick(this.deps.random, [first, ...rest]).nick,
            );
        }
        this.chatter(address);
      },
    );
  }

  private warnShare(connection: HubConnection, shared: number, key: string) {
    const { address, hub } = connection;
    if (connection.kickAt !== undefined) return;
    this.host.line(
      address,
      "chat",
      `${this.host.nick()}: You must share at least ${formatBytes(hub.minShare)} to stay in this hub. You share ${formatBytes(shared)}. Kicking in 30s`,
      hub.bot,
    );
    this.host.updateHub(address, (entry) => ({
      ...entry,
      kickAt: this.deps.now() + KICK_DELAY_MS,
    }));
    this.host.schedule(key, KICK_DELAY_MS, () =>
      this.kick(address, {
        by: hub.bot,
        reason: `Share below minimum (${formatBytes(this.host.shared())} / ${formatBytes(hub.minShare)})`,
      }),
    );
  }
  private welcomeBack(connection: HubConnection, shared: number, key: string) {
    const { address, hub } = connection;
    this.host.cancel(key);
    this.host.updateHub(address, (entry) => {
      const { kickAt: _kickAt, ...rest } = entry;
      return rest;
    });
    this.host.line(
      address,
      "chat",
      `Share check passed: ${formatBytes(shared)}. Welcome, ${this.host.nick()}!`,
      hub.bot,
    );
  }
  checkShare(address: string): void {
    const connection = this.host.connection(address);
    if (!connection || connection.status !== "connected") return;
    const { hub } = connection;
    if (hub.rule === "open" || hub.rule === "full") return;
    const shared = this.host.shared();
    const key = `${hubKey(address)}:kick`;
    if (shared < hub.minShare) {
      this.warnShare(connection, shared, key);
      return;
    }
    if (connection.kickAt !== undefined) {
      this.welcomeBack(connection, shared, key);
    }
    if (hub.rule === "fake-share") this.fakeShareCheck(address);
    else if (hub.address === FUSEHUB && shared > 0)
      this.host.line(
        address,
        "chat",
        `${this.host.nick()}: Type 'fuse' or 'README' in Search. Our slots are always free.`,
        hub.bot,
      );
  }

  private fakeShareCheck(address: string): void {
    const connection = this.host.connection(address);
    if (!connection) return;
    const { hub } = connection;
    const key = `${hubKey(address)}:kick`;
    this.host.cancel(key);
    this.host.schedule(key, FAKE_SHARE_DELAY_MS, () => {
      this.host.line(
        address,
        "chat",
        `Browsing ${this.host.nick()}'s file list...`,
        hub.op,
      );
      this.host.schedule(key, 3_000, () => {
        const files = this.host.fileCount();
        this.host.line(
          address,
          "chat",
          files > 0
            ? `${files} files of .ts, .md and .json in a folder called fuse-games? That is a git repository, not a share.`
            : "Your file list is empty. Nice try.",
          hub.op,
        );
        this.kick(address, { by: hub.op, reason: "Fake share" });
      });
    });
  }

  private kick(
    address: string,
    { by, reason }: { by: string; reason: string },
  ): void {
    // The NMDC kick as DC++ printed it: the kicker announces it in main chat, then the hub drops you.
    this.host.line(
      address,
      "chat",
      `${by} is kicking ${this.host.nick()} because: ${reason}`,
      by,
    );
    this.host.disconnected(address);
  }
}
