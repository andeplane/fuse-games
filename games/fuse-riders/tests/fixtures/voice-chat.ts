import type { TestContext } from "node:test";
import { VoiceChat } from "../../src/online/voice-chat.js";
import { installGlobals, riderDom } from "./rider-dom.js";

/** Close voice while its media devices and DOM are still installed. */
export async function withVoiceChat(
  t: TestContext,
  mediaDevices: EventTarget,
  run: (chat: VoiceChat) => Promise<void> | void,
) {
  riderDom(t);
  installGlobals(t, { navigator: { mediaDevices } });
  const chat = new VoiceChat();
  try {
    await run(chat);
  } finally {
    chat.close();
  }
}
