import { ircEquals, ircLower } from "../irc/casemap";
import { demoChannelList } from "../irc/networks";
import type { ChatTurn } from "./brain";
import { DDR_CHANNEL, DDR_TOPIC, REGULARS, regularsIn } from "./regulars";
export function emptyChannel(name: string): SimChannel {
  return {
    name,
    topic: "",
    topicBy: "",
    members: new Map(),
    history: [],
  };
}
export type SimChannel = {
  name: string;
  topic: string;
  topicBy: string;
  members: Map<string, { nick: string; prefix: string }>;
  history: ChatTurn[];
};

export function seedChannels(channels: Map<string, SimChannel>) {
  const channelNames = new Set(REGULARS.flatMap((r) => r.channels));
  for (const name of channelNames) {
    const listed = demoChannelList().find((entry) =>
      ircEquals(entry.channel, name),
    );
    const channel: SimChannel = {
      name,
      topic: ircEquals(name, DDR_CHANNEL) ? DDR_TOPIC : (listed?.topic ?? ""),
      topicBy: ircEquals(name, DDR_CHANNEL) ? "RiChY" : "Op_Bot",
      members: new Map(),
      history: [],
    };
    for (const regular of regularsIn(name)) {
      // Listed players arrive later, one join at a time. The house regulars are already here.
      if (regular.host === "players.ddr.no") continue;
      channel.members.set(ircLower(regular.nick), {
        nick: regular.nick,
        prefix: regular.prefix,
      });
    }
    channels.set(ircLower(name), channel);
  }
}

/** Batch the visible names for a NAMES response, preserving membership order. */
export function nameBatches(
  members: Iterable<{ prefix: string; nick: string }>,
): string[] {
  const batches: string[] = [];
  const entries = [...members].map((m) => `${m.prefix}${m.nick}`);
  // Several 353s, each comfortably under a real IRC line. The client accumulates them until 366.
  let batch: string[] = [];
  let length = 0;
  const flush = () => {
    if (batch.length === 0) return;
    batches.push(batch.join(" "));
    batch = [];
    length = 0;
  };
  for (const entry of entries) {
    if (length > 0 && length + 1 + entry.length > 400) flush();
    batch.push(entry);
    length += (length > 0 ? 1 : 0) + entry.length;
  }
  flush();
  return batches;
}
